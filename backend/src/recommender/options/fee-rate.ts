import type { McpClient } from "../../mcp/types.js";
import { ORDER_FEE_RATE } from "./fees.js";

/**
 * Comisión por punta que usa el Recomendador.
 * - `iol`: la que IOL cobró de verdad en las últimas órdenes ejecutadas de la cuenta (`sample` órdenes).
 * - `fija`: no hubo muestra (cuenta sin órdenes, modo fixture o IOL falló): `ORDER_FEE_RATE`.
 */
export interface FeeRate {
  rate: number;
  source: "iol" | "fija";
  sample: number;
}

export const FIXED_FEE_RATE: FeeRate = { rate: ORDER_FEE_RATE, source: "fija", sample: 0 };

/** Cuántas órdenes ejecutadas mirar como máximo. */
export const MAX_SAMPLE = 10;
/** Una comisión fuera de (0, 3%) es un dato raro (orden parcial, bonificación, error): se descarta. */
export const MAX_SANE_RATE = 0.03;
const CACHE_MS = 60 * 60 * 1000;
/** Si no hubo muestra se reintenta antes: la cuenta puede operar en cualquier momento. */
const FALLBACK_CACHE_MS = 5 * 60 * 1000;
const LOOKBACK_DAYS = 30;

let cached: { value: FeeRate; until: number } | null = null;
let inFlight: Promise<FeeRate> | null = null;

/** Solo para tests. */
export function resetFeeRateCache(): void {
  cached = null;
  inFlight = null;
}

/**
 * Comisión efectiva (comisión / monto operado) de hasta `MAX_SAMPLE` compras o ventas ya ejecutadas
 * en los últimos 30 días: `get_activities` da los `transaction_id` y `get_order_status` las comisiones.
 * Usa solo tools de lectura. Se queda con la mediana; si no hay muestra o algo falla, `ORDER_FEE_RATE`.
 * Cache de 1 hora y una sola consulta en vuelo.
 */
export function loadFeeRate(mcp: McpClient, nowMs = Date.now()): Promise<FeeRate> {
  if (cached && cached.until > nowMs) return Promise.resolve(cached.value);
  if (inFlight) return inFlight;
  inFlight = computeFeeRate(mcp)
    .catch(() => FIXED_FEE_RATE)
    .then((value) => {
      cached = { value, until: nowMs + (value.source === "iol" ? CACHE_MS : FALLBACK_CACHE_MS) };
      return value;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

async function computeFeeRate(mcp: McpClient): Promise<FeeRate> {
  const end = new Date();
  const start = new Date(end.getTime() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const raw = await mcp.callTool("get_activities", { start_date: isoDate(start), end_date: isoDate(end) });
  const ids = tradeIds(firstArray(unwrap(raw))).slice(0, MAX_SAMPLE);
  if (ids.length === 0) return FIXED_FEE_RATE;

  const rates = await Promise.all(
    ids.map(async (id) => {
      try {
        return orderFeeRate(unwrap(await mcp.callTool("get_order_status", { order_id: id })));
      } catch {
        return null;
      }
    }),
  );
  const valid = rates.filter((r): r is number => r != null);
  if (valid.length === 0) return FIXED_FEE_RATE;
  const rate = median(valid);
  if (!(rate > 0 && rate < MAX_SANE_RATE)) return FIXED_FEE_RATE;
  return { rate: Math.round(rate * 1e6) / 1e6, source: "iol", sample: valid.length };
}

/** `transaction_id` de las compras y ventas (no depósitos ni extracciones), más nuevas primero. */
export function tradeIds(activities: unknown[]): number[] {
  const ids: number[] = [];
  for (const a of activities) {
    if (!isRecord(a)) continue;
    const id = Number(a.transaction_id ?? a.order_id);
    if (!Number.isInteger(id) || id <= 0 || ids.includes(id)) continue;
    const kind = [a.type, a.operation_type, a.operation, a.description, a.side, a.concept]
      .filter((v) => typeof v === "string")
      .join(" ")
      .toLowerCase();
    if (kind && !/compra|venta|buy|sell/.test(kind)) continue;
    if (/cancel|rechaz|reject/.test(String(a.status ?? a.state ?? "").toLowerCase())) continue;
    ids.push(id);
  }
  return ids;
}

/** Comisión / monto de una orden terminada, o null si no sirve (sin ejecutar, sin datos o absurda). */
export function orderFeeRate(order: unknown): number | null {
  if (!isRecord(order)) return null;
  const status = String(order.status ?? order.state ?? "").toLowerCase();
  if (status && !/terminad|ejecutad|complet|filled|executed|done/.test(status)) return null;
  const amount = num(order.operation_amount);
  const feesArs = num(order.fees_ars);
  const feesUsd = num(order.fees_usd);
  const fees = feesArs > 0 ? feesArs : feesUsd;
  if (!(amount > 0) || !(fees > 0)) return null;
  const rate = fees / amount;
  return rate > 0 && rate < MAX_SANE_RATE ? rate : null;
}

/** La tasa en %, como la mostramos (la fija queda igual que antes: "0.5%"). */
export function feePercent(fee: FeeRate): string {
  if (fee.source === "fija") return `${fee.rate * 100}%`;
  return `${(fee.rate * 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })}%`;
}

/** Cómo se cuenta la comisión en los textos de las opciones. */
export function feeRateText(fee: FeeRate): string {
  return fee.source === "iol"
    ? `lo que IOL te cobró en ${fee.sample === 1 ? "tu última orden ejecutada" : `tus últimas ${fee.sample} órdenes ejecutadas`}`
    : "lo que IOL cobró hoy en compras reales de bonos";
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function num(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function unwrap(raw: unknown): unknown {
  return isRecord(raw) && "result" in raw ? raw.result : raw;
}

/** `get_activities` puede venir como lista o como objeto con la lista adentro. */
function firstArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (!isRecord(v)) return [];
  for (const key of ["activities", "operations", "movements", "items", "data"]) {
    if (Array.isArray(v[key])) return v[key] as unknown[];
  }
  const arrays = Object.values(v).filter(Array.isArray) as unknown[][];
  return arrays.flat();
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
