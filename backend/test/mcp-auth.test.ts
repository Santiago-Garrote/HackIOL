import { describe, expect, it } from "vitest";
import { IolOAuthProvider, OAUTH_REDIRECT_URL, type IolOAuthState } from "../src/mcp/oauth.js";
import type { StoredOAuthState, TokenStore } from "../src/mcp/token-store.js";
import { mcpAuthRoutes, type McpAuthOptions } from "../src/routes/mcp-auth.js";

class MemoryStore implements TokenStore {
  constructor(public state: IolOAuthState = {}) {}
  async load() {
    return structuredClone(this.state);
  }
  async save(s: StoredOAuthState) {
    this.state = JSON.parse(JSON.stringify(s));
  }
}

const SERVER = "https://mcp.test";
const AUTH = "https://auth.test";
const BACKEND = "https://backend.test";
const FRONT = "https://front.test";

/** IOL de mentira: discovery, registro dinámico y token endpoint. Sin red. */
function fakeIol() {
  const calls: { url: string; body?: string }[] = [];
  let n = 0;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    const body = typeof init?.body === "string" ? init.body : init?.body?.toString();
    calls.push({ url: url.toString(), body });
    if (url.origin === SERVER && url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
      return json({ resource: SERVER, authorization_servers: [AUTH] });
    }
    if (url.origin === AUTH && url.pathname.startsWith("/.well-known/oauth-authorization-server")) {
      return json({
        issuer: AUTH,
        authorization_endpoint: `${AUTH}/authorize`,
        token_endpoint: `${AUTH}/token`,
        registration_endpoint: `${AUTH}/register`,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (url.toString() === `${AUTH}/register`) {
      const meta = JSON.parse(body ?? "{}");
      return json({ ...meta, client_id: `client-${++n}` }, 201);
    }
    if (url.toString() === `${AUTH}/token`) {
      return json({ access_token: "access-new", refresh_token: "refresh-new", token_type: "Bearer", expires_in: 900 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { fetchFn, calls };
}

function setup(state: IolOAuthState = {}, extra: Partial<McpAuthOptions> = {}) {
  const store = new MemoryStore(state);
  const iol = fakeIol();
  let resets = 0;
  const app = mcpAuthRoutes({
    store,
    serverUrl: SERVER,
    fetchFn: iol.fetchFn,
    check: async () => ({ ok: true }),
    reset: async () => {
      resets++;
    },
    env: { PUBLIC_BACKEND_URL: BACKEND, FRONTEND_URL: FRONT },
    ...extra,
  });
  return { app, store, iol, resets: () => resets };
}

const tokens = { access_token: "a1", refresh_token: "r1", token_type: "Bearer", expires_in: 900 };
const post = (body?: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: body === undefined ? undefined : JSON.stringify(body),
});

describe("GET /mcp/status", () => {
  it("sin tokens: desconectado", async () => {
    const { app } = setup();
    const res = await app.request("/mcp/status");
    expect(await res.json()).toEqual({ connected: false });
  });

  it("con tokens y chequeo OK: conectado con vencimiento, sin devolver tokens", async () => {
    const exp = Date.parse("2026-12-12T15:00:00Z");
    const { app } = setup({ tokens, tokensExpireAt: exp });
    const body = await (await app.request("/mcp/status")).json();
    expect(body).toEqual({ connected: true, expiresAt: "2026-12-12T15:00:00.000Z" });
    expect(JSON.stringify(body)).not.toContain("a1");
  });

  it("con tokens pero el chequeo falla: desconectado con el motivo", async () => {
    const { app } = setup({ tokens }, { check: async () => ({ ok: false, error: "refresh rechazado" }) });
    expect(await (await app.request("/mcp/status")).json()).toEqual({ connected: false, error: "refresh rechazado" });
  });

  it("cachea el resultado 30 s", async () => {
    let checks = 0;
    let t = 0;
    const { app } = setup({ tokens }, { check: async () => (checks++, { ok: true }), now: () => t });
    await app.request("/mcp/status");
    await app.request("/mcp/status");
    expect(checks).toBe(1);
    t = 31_000;
    await app.request("/mcp/status");
    expect(checks).toBe(2);
  });
});

describe("POST /mcp/connect + GET /mcp/callback", () => {
  it("devuelve la URL de autorización con state y code_challenge, y registra un cliente para el callback web", async () => {
    const legacy = { client_id: "cli", redirect_uris: [OAUTH_REDIRECT_URL] };
    const { app, store } = setup({ clientInformation: legacy });
    const res = await app.request("/mcp/connect", post({}));
    expect(res.status).toBe(200);
    const url = new URL((await res.json()).authorizationUrl);
    expect(url.origin + url.pathname).toBe(`${AUTH}/authorize`);
    expect(url.searchParams.get("state")).toMatch(/^[0-9a-f]{32}$/);
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(`${BACKEND}/mcp/callback`);
    // El cliente de la CLI (localhost) queda intacto; el web se guarda aparte.
    expect(store.state.clientInformation).toEqual(legacy);
    expect(store.state.clients?.[`${BACKEND}/mcp/callback`]?.client_id).toBe("client-1");
    expect(store.state.codeVerifier).toBeUndefined();
  });

  it("si ya hay cuenta conectada pide reconnect: true", async () => {
    const { app } = setup({ tokens });
    expect((await app.request("/mcp/connect", post({}))).status).toBe(409);
    expect((await app.request("/mcp/connect", post({ reconnect: true }))).status).toBe(200);
  });

  it("callback con state desconocido: vuelve al front con error y no toca los tokens", async () => {
    const { app, store } = setup({ tokens });
    await app.request("/mcp/connect", post({ reconnect: true }));
    const res = await app.request("/mcp/callback?code=abc&state=otro");
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin).toBe(FRONT);
    expect(loc.searchParams.get("iol")).toBe("error");
    expect(loc.searchParams.get("motivo")).toBeTruthy();
    expect(store.state.tokens?.access_token).toBe("a1");
  });

  it("callback válido: canjea el código, guarda los tokens, resetea la conexión y vuelve a la página", async () => {
    const { app, store, iol, resets } = setup();
    const { authorizationUrl } = await (await app.request("/mcp/connect", post({ returnTo: "/stress" }))).json();
    const state = new URL(authorizationUrl).searchParams.get("state")!;
    const res = await app.request(`/mcp/callback?code=the-code&state=${state}`);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${FRONT}/stress?iol=conectado`);
    expect(store.state.tokens?.access_token).toBe("access-new");
    expect(store.state.tokensClient?.client_id).toBe("client-1");
    expect(resets()).toBe(1);
    const tokenCall = iol.calls.find((c) => c.url === `${AUTH}/token`)!;
    expect(tokenCall.body).toContain("code=the-code");
    expect(tokenCall.body).toContain("code_verifier=");
    // El state es de un solo uso.
    const again = await app.request(`/mcp/callback?code=the-code&state=${state}`);
    expect(new URL(again.headers.get("location")!).searchParams.get("iol")).toBe("error");
    // El backend headless refresca con el cliente que emitió los tokens, no con el de la CLI.
    const headless = new IolOAuthProvider({ store });
    expect((await headless.clientInformation())?.client_id).toBe("client-1");
  });

  it("returnTo externo se ignora", async () => {
    const { app } = setup();
    const { authorizationUrl } = await (await app.request("/mcp/connect", post({ returnTo: "//evil.test" }))).json();
    const state = new URL(authorizationUrl).searchParams.get("state")!;
    const res = await app.request(`/mcp/callback?code=c&state=${state}`);
    expect(res.headers.get("location")).toBe(`${FRONT}/?iol=conectado`);
  });

  it("IOL rechaza la autorización: vuelve con error", async () => {
    const { app } = setup();
    const { authorizationUrl } = await (await app.request("/mcp/connect", post({}))).json();
    const state = new URL(authorizationUrl).searchParams.get("state")!;
    const res = await app.request(`/mcp/callback?error=access_denied&state=${state}`);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.searchParams.get("iol")).toBe("error");
    expect(loc.searchParams.get("motivo")).toContain("access_denied");
  });
});

describe("CONNECT_KEY y disconnect", () => {
  it("con CONNECT_KEY, connect y disconnect piden el header", async () => {
    const { app } = setup({}, { env: { PUBLIC_BACKEND_URL: BACKEND, FRONTEND_URL: FRONT, CONNECT_KEY: "s3cret" } });
    expect((await app.request("/mcp/connect", post({}))).status).toBe(401);
    expect((await app.request("/mcp/connect", post({}, { "x-connect-key": "nope" }))).status).toBe(401);
    expect((await app.request("/mcp/connect", post({}, { "x-connect-key": "s3cret" }))).status).toBe(200);
    expect((await app.request("/mcp/disconnect", post())).status).toBe(401);
  });

  it("disconnect borra los tokens y deja los clientes registrados", async () => {
    const { app, store, resets } = setup({ tokens, tokensExpireAt: 1, clientInformation: { client_id: "cli" } });
    const res = await app.request("/mcp/disconnect", post());
    expect(await res.json()).toEqual({ connected: false });
    expect(store.state.tokens).toBeUndefined();
    expect(store.state.clientInformation).toEqual({ client_id: "cli" });
    expect(resets()).toBe(1);
    expect(await (await app.request("/mcp/status")).json()).toEqual({ connected: false });
  });
});
