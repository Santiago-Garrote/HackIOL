import type { McpClient } from "../../mcp/types.js";
import type { FeeRate } from "./fee-rate.js";

/**
 * Comisiones de una orden, sin inventar tasas. Por cada punta, en este orden:
 * 1. La que informa IOL al validar esa misma orden (`validate_order`, `validate_caucion`,
 *    `validate_fci_subscription`). Al 12/12/2026 el simulador no la informa (o pide DDJJ antes).
 * 2. La que IOL cobró de verdad en las últimas órdenes ejecutadas de la cuenta (`loadFeeRate`).
 * 3. Si no hay ninguna: queda sin informar ("IOL la informa al validar"), no se resta del resultado
 *    y la opción lo dice en sus riesgos (`FEE_UNKNOWN_PREFIX`).
 */

/** Cómo empieza el riesgo de una opción con alguna comisión sin informar (el ranking y la traza lo buscan). */
export const FEE_UNKNOWN_PREFIX = "Comisión sin informar";
/** Lo que se muestra en lugar de una comisión que IOL todavía no dio. */
export const FEE_UNKNOWN_TEXT = "IOL la informa al validar";

export type FeeSource = "validación" | "medida" | "desconocida";

export interface LegFee {
  /** En la moneda de la punta; `null` si no se sabe. */
  amount: number | null;
  source: FeeSource;
}

/** Comisión de una punta de `base` (monto operado), con la informada por IOL si la hay. */
export function legFee(base: number, fee: FeeRate, reported: number | null = null): LegFee {
  if (reported != null) return { amount: reported, source: "validación" };
  if (fee.source === "iol") return { amount: base * fee.rate, source: "medida" };
  return { amount: null, source: "desconocida" };
}

/**
 * Orden por monto: la comisión sale del mismo monto. Con comisión informada, se invierte el monto
 * menos esa comisión; con tasa medida, `amount / (1 + rate)`; sin dato, todo el monto (y la comisión
 * queda sin informar).
 */
export function splitOrderFee(amount: number, fee: FeeRate, reported: number | null = null): { invested: number } & LegFee {
  if (reported != null) return { invested: amount - reported, amount: reported, source: "validación" };
  if (fee.source === "iol") {
    const invested = amount / (1 + fee.rate);
    return { invested, amount: amount - invested, source: "medida" };
  }
  return { invested: amount, amount: null, source: "desconocida" };
}

/** Lo que dijo IOL al validar una orden: estado, mensaje y comisiones si las informó. */
export interface OrderValidation {
  status: string;
  message?: string;
  fees: number | null;
  raw: unknown;
}

/** `validate_order` (solo valida, no manda nada al mercado) para leer las comisiones de esa orden exacta. */
export async function validateOrder(mcp: McpClient, args: Record<string, unknown>): Promise<OrderValidation> {
  try {
    const raw = await mcp.callTool("validate_order", args);
    const v = isRecord(raw) && isRecord(raw.result) ? raw.result : raw;
    if (!isRecord(v)) return { status: "sin estado", fees: null, raw };
    const status =
      v.requires_ddjj === true
        ? "requires_ddjj"
        : typeof v.status === "string"
          ? v.status
          : v.valid === true
            ? "validated"
            : v.valid === false
              ? "rejected"
              : "sin estado";
    const message = [v.message, v.error].find((x): x is string => typeof x === "string" && x.length > 0);
    return { status, ...(message ? { message } : {}), fees: reportedFees(v), raw };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : String(err), fees: null, raw: null };
  }
}

/** Comisiones que trae una respuesta de `validate_*`, o `null` si no trae ninguna. */
export function reportedFees(v: unknown): number | null {
  if (!isRecord(v)) return null;
  for (const key of ["fees", "estimated_fees", "commission", "commissions", "total_fees"]) {
    const n = asNumber(v[key]);
    if (n !== null) return n;
  }
  const cost = v.cost ?? v.estimated_cost;
  if (isRecord(cost)) {
    for (const key of ["fees", "commission", "commissions"]) {
      const n = asNumber(cost[key]);
      if (n !== null) return n;
    }
  }
  return null;
}

/** Texto de la comisión de una opción, por punta. `legs`: nombre de la punta → su comisión. */
export function feeRisk(legs: Array<{ name: string; fee: LegFee }>, fee: FeeRate, format: (leg: string, n: number) => string): string {
  const unknown = legs.filter((l) => l.fee.source === "desconocida");
  const known = legs.filter((l) => l.fee.source !== "desconocida");
  const knownText = known
    .map((l) =>
      l.fee.source === "validación"
        ? `${l.name}: ${format(l.name, l.fee.amount!)} informada por IOL al validar`
        : `${l.name}: ${format(l.name, l.fee.amount!)}, la tasa que IOL te cobró en ${fee.sample === 1 ? "tu última orden ejecutada" : `tus últimas ${fee.sample} órdenes ejecutadas`}`,
    )
    .join("; ");
  if (!unknown.length) return `Comisiones: ${knownText}. IOL confirma el costo exacto al validar la orden.`;
  const which = unknown.map((l) => l.name).join(" y ");
  return (
    `${FEE_UNKNOWN_PREFIX} (${which}): ${FEE_UNKNOWN_TEXT}; no hay órdenes ejecutadas en la cuenta para medirla, ` +
    `así que no está restada de este resultado.` +
    (knownText ? ` ${knownText}.` : "")
  );
}

export function hasUnknownFee(risks: string[]): boolean {
  return risks.some((r) => r.startsWith(FEE_UNKNOWN_PREFIX));
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (isRecord(v) && typeof v.amount === "number" && Number.isFinite(v.amount)) return v.amount;
  return null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
