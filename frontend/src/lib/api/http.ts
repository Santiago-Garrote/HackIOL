import type { Api } from "./client";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${init?.method ?? "GET"} ${path} → ${res.status} ${text}`.trim());
  }
  return (await res.json()) as T;
}

const post = <T>(path: string, body: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(body) });

/** Cliente contra el backend real. Las rutas siguen el contrato provisorio de #25. */
export const httpApi: Api = {
  getBalance: () => call("/balance"),
  recommend: (req) => post("/recommend", req),
  stress: (req) => post("/stress", req),
  validateExecution: (req) => post("/execute/validate", req),
  acceptDdjj: (req) => post("/execute/ddjj", req),
  confirmExecution: (req) => post("/execute/confirm", req),
  getOrderStatus: (orderId) => call(`/execute/status/${encodeURIComponent(orderId)}`),
  getTrace: (id) => call(`/traces/${encodeURIComponent(id)}`),
  fireRule: (req) => post("/rules/fire", req),
};
