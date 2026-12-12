import { Hono } from "hono";
import { loadFeeRate } from "../recommender/options/fee-rate.js";
import { getMepRate } from "../recommender/options/mep.js";
import type { RouteDeps } from "./deps.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const unwrap = (raw: unknown): unknown => (isRecord(raw) && "result" in raw ? raw.result : raw);
const positive = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/**
 * Datos de referencia en vivo para los cálculos del frontend. Cada dato es `null` si IOL no lo dio:
 * el frontend nunca lo reemplaza por un número fijo.
 *
 * - `GET /reference`: TNA de la caución colocadora a 1 día (`get_caucion_rate`), dólar MEP implícito
 *   (AL30 / AL30D con `get_asset_quote`) y la comisión por orden que IOL cobró de verdad en las últimas
 *   órdenes ejecutadas de la cuenta (`get_activities` + `get_order_status`, vía `loadFeeRate`). Si la
 *   cuenta no tiene órdenes para medirla, `orderFeeRate` es `null` (IOL informa la comisión al validar).
 * - `GET /reference/contract/:symbol`: cuántas unidades del subyacente cubre un contrato (o lote) del
 *   símbolo, según `units_per_lot` de `get_asset_quote`. Lo usa el seguro con opciones.
 */
export function referenceRoutes(deps: RouteDeps) {
  return new Hono()
    .get("/reference", async (c) => {
      const [caucionTna, mep, fee] = await Promise.all([
        deps.mcp
          .callTool<unknown>("get_caucion_rate", { caucion_type: "colocadora", currency: "ARS", days: 1 })
          .then((raw) => {
            const v = unwrap(raw);
            const rate = positive(isRecord(v) ? v.rate : undefined);
            return rate === null ? null : rate / 100;
          })
          .catch(() => null),
        getMepRate(deps.mcp).catch(() => null),
        loadFeeRate(deps.mcp).catch(() => null),
      ]);
      const measured = fee && fee.source === "iol" ? fee : null;
      return c.json({
        caucionTna,
        mep,
        orderFeeRate: measured ? measured.rate : null,
        orderFeeSample: measured ? measured.sample : 0,
        asOf: new Date().toISOString(),
      });
    })
    .get("/reference/contract/:symbol", async (c) => {
      const symbol = c.req.param("symbol").trim().toUpperCase();
      const unitsPerLot = await deps.mcp
        .callTool<unknown>("get_asset_quote", { symbol, market: "BCBA", term: "t1" })
        .then((raw) => {
          const q = unwrap(raw);
          if (!isRecord(q)) return null;
          const trade = isRecord(q.trade) ? q.trade : {};
          return positive(trade.units_per_lot) ?? positive(q.units_per_lot);
        })
        .catch(() => null);
      return c.json({ symbol, unitsPerLot, asOf: new Date().toISOString() });
    });
}
