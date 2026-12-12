import type { Api } from "./client";
import { ApiError, isUnavailable } from "./errors";

/**
 * URL del backend, sin la barra final. Sale de `NEXT_PUBLIC_API_URL`; solo en `next dev`, si falta,
 * se usa el backend local (http://localhost:8000). `next build` falla sin ella (ver `next.config.ts`).
 */
export const API_URL =
  (process.env.NEXT_PUBLIC_API_URL ?? "").trim().replace(/\/+$/, "") ||
  (process.env.NODE_ENV === "development" ? "http://localhost:8000" : "");

const BASE_URL = API_URL;

/** `route` es la ruta sin ids ("/traces/:id"), para los mensajes. */
export async function call<T>(path: string, init?: RequestInit, route = path): Promise<T> {
  const endpoint = `${init?.method ?? "GET"} ${route}`;
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    throw new ApiError(0, endpoint, `No pudimos conectar con el servidor (${endpoint}). Revisá tu conexión y probá de nuevo.`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let message: string | undefined;
    try {
      const body = JSON.parse(text) as { error?: unknown };
      if (typeof body.error === "string" && body.error.trim()) message = body.error;
    } catch {
      // Cuerpo no JSON: no es nuestro backend (o es un error del proxy).
    }
    throw new ApiError(
      res.status,
      endpoint,
      message ?? `El servidor respondió ${res.status} en ${endpoint}.`,
      isUnavailable(res.status, message),
    );
  }
  return (await res.json()) as T;
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(body) });

/** Cliente contra el backend real. Rutas y cuerpos según `backend/src/routes/*` (#25). */
export const httpApi: Api = {
  getBalance: () => call("/balance"),
  recommend: (req) => post("/recommend", req),
  stress: (req) => post("/stress", req),
  validateExecution: (req) => post("/execute/validate", req),
  acceptDdjj: (req) => post("/execute/ddjj", req),
  confirmExecution: (req) => post("/execute/confirm", req),
  getOrderStatus: (orderId) => call(`/execute/status/${encodeURIComponent(orderId)}`, undefined, "/execute/status/:id"),
  getTrace: (id) => call(`/traces/${encodeURIComponent(id)}`, undefined, "/traces/:id"),
  listTraces: () => call("/traces"),
  fireRule: (req) => post("/rules/fire", req),
  getRules: () => call("/rules"),
  saveRules: (rules) => call("/rules", { method: "PUT", body: JSON.stringify(rules) }),
  getMcpStatus: () => call("/mcp/status"),
  connectMcp: (req = {}, connectKey) =>
    call("/mcp/connect", { method: "POST", body: JSON.stringify(req), headers: connectKey ? { "x-connect-key": connectKey } : {} }),
  disconnectMcp: (connectKey) =>
    call("/mcp/disconnect", { method: "POST", body: "{}", headers: connectKey ? { "x-connect-key": connectKey } : {} }),
};
