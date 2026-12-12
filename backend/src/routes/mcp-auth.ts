/**
 * Conectar la cuenta de IOL desde la web, sin la CLI (`npm run login` sigue andando igual).
 *
 *   GET  /mcp/status      → { connected, expiresAt?, error? }   (nunca devuelve tokens; cache 30 s)
 *   POST /mcp/connect     → { authorizationUrl }   body opcional { reconnect?: true, returnTo?: "/ruta" }
 *   GET  /mcp/callback    → canjea el código, guarda los tokens y redirige al front (?iol=conectado | ?iol=error&motivo=…)
 *   POST /mcp/disconnect  → borra los tokens guardados
 *
 * OAuth: registro dinámico de un cliente propio para `<backend>/mcp/callback` (el de la CLI, con
 * redirect a localhost, queda intacto), PKCE S256; el verifier y el `state` viven en memoria 10 min
 * (una sola réplica). Los tokens van al mismo TokenStore que usa el backend (archivo o blob).
 *
 * Una cuenta por despliegue: con `CONNECT_KEY` definida, connect y disconnect piden el header
 * `x-connect-key` con ese valor. Si ya hay una cuenta conectada, connect pide `{ reconnect: true }`.
 */
import { timingSafeEqual } from "node:crypto";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { Hono, type Context } from "hono";
import { clearStoredTokens, MCP_SERVER_URL, WebLoginProvider, type IolOAuthState } from "../mcp/oauth.js";
import { getTokenStore, type TokenStore } from "../mcp/token-store.js";

export interface McpStatus {
  connected: boolean;
  /** Vencimiento del access token actual (se renueva solo con el refresh token). */
  expiresAt?: string;
  error?: string;
}

type Check = () => Promise<{ ok: true } | { ok: false; error: string }>;

export interface McpAuthOptions {
  store?: TokenStore;
  serverUrl?: string;
  fetchFn?: typeof fetch;
  /** Chequeo barato de que la conexión anda (en la app: `checkMcpConnection(mcp)`). */
  check?: Check;
  /** Cierra la conexión viva para que la próxima llamada use los tokens nuevos. */
  reset?: () => Promise<void>;
  /** PUBLIC_BACKEND_URL, FRONTEND_URL, CORS_ORIGIN, CONNECT_KEY. */
  env?: NodeJS.ProcessEnv;
  now?: () => number;
}

const STATUS_TTL_MS = 30_000;
const PENDING_TTL_MS = 10 * 60_000;
const MAX_PENDING = 50;

interface Pending {
  codeVerifier: string;
  redirectUrl: string;
  returnTo: string;
  expiresAt: number;
}

const trimSlash = (s: string) => s.trim().replace(/\/+$/, "");

/** Solo rutas internas simples ("/stress", "/cuenta"): nada de "//otro-host" ni query. */
function safeReturnTo(v: unknown): string {
  return typeof v === "string" && /^\/[A-Za-z0-9/_-]{0,100}$/.test(v) && !v.startsWith("//") ? v : "/";
}

function keyMatches(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300);

export function mcpAuthRoutes(opts: McpAuthOptions = {}) {
  const env = opts.env ?? process.env;
  const now = opts.now ?? Date.now;
  const serverUrl = opts.serverUrl ?? MCP_SERVER_URL;
  const check: Check = opts.check ?? (async () => ({ ok: true }));
  const reset = opts.reset ?? (async () => {});
  let store = opts.store;
  const getStore = () => (store ??= getTokenStore());

  const pending = new Map<string, Pending>();
  let statusCache: { at: number; body: McpStatus } | undefined;

  const frontendBase = () =>
    trimSlash(env.FRONTEND_URL || (env.CORS_ORIGIN ?? "").split(",")[0] || "http://localhost:3000");

  /** URL pública del backend: PUBLIC_BACKEND_URL o, si falta, la del pedido (respetando el proxy de Azure). */
  const backendBase = (c: Context) => {
    if (env.PUBLIC_BACKEND_URL?.trim()) return trimSlash(env.PUBLIC_BACKEND_URL);
    const url = new URL(c.req.url);
    const proto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "");
    const host = c.req.header("x-forwarded-host")?.split(",")[0]?.trim() || c.req.header("host") || url.host;
    return `${proto}://${host}`;
  };

  /** Con CONNECT_KEY, solo quien la tenga conecta o desconecta la cuenta. */
  const guard = (c: Context) => {
    const key = env.CONNECT_KEY?.trim();
    if (key && !keyMatches(c.req.header("x-connect-key"), key)) {
      return c.json({ error: "Falta la clave para conectar la cuenta de IOL (header x-connect-key)." }, 401);
    }
    return undefined;
  };

  async function computeStatus(): Promise<McpStatus> {
    try {
      const before: IolOAuthState = await getStore().load();
      if (!before.tokens?.access_token && !before.tokens?.refresh_token) return { connected: false };
      const r = await check();
      // El chequeo puede haber renovado el token: el vencimiento se lee después.
      const after: IolOAuthState = await getStore().load();
      const expiresAt = after.tokensExpireAt ? new Date(after.tokensExpireAt).toISOString() : undefined;
      return r.ok ? { connected: true, ...(expiresAt ? { expiresAt } : {}) } : { connected: false, error: r.error };
    } catch (err) {
      return { connected: false, error: errMsg(err) };
    }
  }

  async function status(): Promise<McpStatus> {
    if (statusCache && now() - statusCache.at < STATUS_TTL_MS) return statusCache.body;
    const body = await computeStatus();
    statusCache = { at: now(), body };
    return body;
  }

  function prune() {
    for (const [k, p] of pending) if (p.expiresAt <= now()) pending.delete(k);
    while (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value as string);
  }

  const app = new Hono();

  app.get("/mcp/status", async (c) => c.json(await status()));

  app.post("/mcp/connect", async (c) => {
    const denied = guard(c);
    if (denied) return denied;
    const body = (await c.req.json().catch(() => ({}))) as { reconnect?: unknown; returnTo?: unknown };
    statusCache = undefined;
    if (body.reconnect !== true && (await status()).connected) {
      return c.json({ error: "Ya hay una cuenta de IOL conectada. Mandá { reconnect: true } para reemplazarla.", connected: true }, 409);
    }
    const redirectUrl = `${backendBase(c)}/mcp/callback`;
    const provider = new WebLoginProvider({ store: getStore(), redirectUrl });
    try {
      const result = await auth(provider, { serverUrl, fetchFn: opts.fetchFn });
      if (result !== "REDIRECT" || !provider.authorizationUrl) throw new Error("IOL no devolvió la página de autorización");
      prune();
      pending.set(provider.state(), {
        codeVerifier: await provider.codeVerifier(),
        redirectUrl,
        returnTo: safeReturnTo(body.returnTo),
        expiresAt: now() + PENDING_TTL_MS,
      });
      return c.json({ authorizationUrl: provider.authorizationUrl.toString() });
    } catch (err) {
      console.error(`[mcp-auth] connect: ${errMsg(err)}`);
      return c.json({ error: `No se pudo iniciar la conexión con IOL: ${errMsg(err)}` }, 502);
    }
  });

  app.get("/mcp/callback", async (c) => {
    const state = c.req.query("state") ?? "";
    const entry = pending.get(state);
    if (entry) pending.delete(state);
    const back = (returnTo: string, params: Record<string, string>) =>
      c.redirect(`${frontendBase()}${returnTo}?${new URLSearchParams(params).toString()}`, 302);
    const fail = (motivo: string, returnTo = "/") => back(returnTo, { iol: "error", motivo });

    if (!entry || entry.expiresAt <= now()) return fail("El pedido de conexión venció o no es válido. Probá de nuevo.");
    const oauthError = c.req.query("error");
    if (oauthError) return fail(`IOL no autorizó la conexión (${oauthError.slice(0, 60)}).`, entry.returnTo);
    const code = c.req.query("code");
    if (!code) return fail("IOL no devolvió el código de autorización.", entry.returnTo);

    const provider = new WebLoginProvider({
      store: getStore(),
      redirectUrl: entry.redirectUrl,
      state,
      codeVerifier: entry.codeVerifier,
    });
    try {
      await auth(provider, { serverUrl, authorizationCode: code, fetchFn: opts.fetchFn });
    } catch (err) {
      console.error(`[mcp-auth] callback: ${errMsg(err)}`);
      return fail(`No se pudo completar la conexión con IOL: ${errMsg(err)}`, entry.returnTo);
    }
    statusCache = undefined;
    await reset().catch(() => {});
    return back(entry.returnTo, { iol: "conectado" });
  });

  app.post("/mcp/disconnect", async (c) => {
    const denied = guard(c);
    if (denied) return denied;
    await clearStoredTokens(getStore());
    statusCache = undefined;
    await reset().catch(() => {});
    return c.json({ connected: false } satisfies McpStatus);
  });

  return app;
}
