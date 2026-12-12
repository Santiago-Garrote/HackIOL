import { NO_REFERENCE, type ReferenceRates } from "@/lib/rules";
import { call } from "./http";

/**
 * Datos de referencia de IOL para las reglas: caución a 1 día, dólar MEP y la comisión que IOL
 * cobró en las últimas órdenes de la cuenta (`GET /reference`). Si el backend o IOL fallan, la
 * regla dice que no hay dato en vez de inventarlo.
 */
export async function getReferenceRates(): Promise<ReferenceRates> {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  return call<Partial<Record<keyof ReferenceRates, unknown>>>("/reference")
    .then((r) => ({ caucionTna: num(r.caucionTna), mep: num(r.mep), orderFeeRate: num(r.orderFeeRate) }))
    .catch(() => ({ ...NO_REFERENCE }));
}
