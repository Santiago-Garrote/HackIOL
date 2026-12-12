import { Hono } from "hono";
import { HttpError } from "../http-error.js";
import type { RouteDeps } from "./deps.js";

/**
 * Visión implícita del mercado (#91): qué está descontando el mercado hoy, para mostrar al lado
 * del escenario histórico del Stress test. Dos lecturas, las dos de tools del MCP de IOL:
 *
 * - Volatilidad implícita de las opciones de GGAL (`get_options_chain`) → movimiento esperado a 30 días.
 * - Pendiente de la curva de tasa fija en pesos (`get_yield_curve`, `ars-fija-soberana`).
 *
 * La forma de la respuesta es `MarketView` de `frontend/src/lib/modules/market-view.ts`.
 */

export const MARKET_VIEW_UNDERLYING = "GGAL";
export const MARKET_VIEW_CURVE = "ars-fija-soberana";

/** Vencimientos con menos días que esto tienen IV muy ruidosa (pocos días, poco tiempo de valor): se saltean si hay otro. */
export const MIN_DAYS_TO_EXPIRY = 14;
/** IV por encima de esto (300 % anual) se toma como dato roto, no como expectativa del mercado. */
export const MAX_SANE_IV = 3;
/** Diferencia largo − corto, en puntos porcentuales, por debajo de la cual la curva se considera plana. */
export const FLAT_SLOPE_PP = 1;

export interface IolOption {
  symbol: string;
  option_type: string; // "C" call, "V" put
  strike_price: number;
  expiration: string;
  implied_volatility: number | null;
  is_stale?: boolean;
}

export interface IolOptionsChain {
  underlying: string;
  spot_price: number;
  options: IolOption[];
}

export interface IolCurvePoint {
  ticker: string;
  state?: string;
  days: number;
  tir: number | null;
}

export interface IolYieldCurve {
  as_of?: string;
  curve_id?: string;
  label?: string;
  points: IolCurvePoint[];
}

export type CurveSlope = "positiva" | "plana" | "invertida";

export interface MarketView {
  asOf: string;
  options: {
    underlying: string;
    spot: number;
    atmStrike: number;
    expiration: string;
    daysToExpiry: number;
    impliedVolPct: number;
    impliedMove30dPct: number;
    source: "get_options_chain";
  };
  curve: {
    curveId: string;
    label: string;
    points: { ticker: string; days: number; tirPct: number }[];
    shortRatePct: number;
    longRatePct: number;
    slope: CurveSlope;
    source: "get_yield_curve";
  };
  readout: string[];
}

const DAY_MS = 86_400_000;
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const pct = (n: number) => `${round(n).toLocaleString("es-AR")}%`;

function validIv(o: IolOption): boolean {
  const iv = o.implied_volatility;
  return typeof iv === "number" && Number.isFinite(iv) && iv > 0 && iv <= MAX_SANE_IV && !o.is_stale;
}

/**
 * IV "at the money". Criterio:
 * 1. Solo opciones con IV > 0, ≤ 300 % y que no estén `is_stale`.
 * 2. Vencimiento más próximo con al menos 14 días; si ninguno llega, el más próximo que haya.
 * 3. Strike más cercano al spot en ese vencimiento.
 * 4. IV = promedio de la call y la put de ese strike (las que pasaron el filtro).
 */
export function atmImpliedVol(chain: IolOptionsChain, now: Date) {
  const spot = chain.spot_price;
  if (!Number.isFinite(spot) || spot <= 0) throw new HttpError(502, "get_options_chain no trajo el precio del subyacente");
  const valid = (chain.options ?? []).filter(validIv);
  const daysTo = (exp: string) => (Date.parse(exp) - now.getTime()) / DAY_MS;
  const expirations = [...new Set(valid.map((o) => o.expiration))]
    .filter((e) => daysTo(e) > 0)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  if (!expirations.length) throw new HttpError(502, "get_options_chain no trajo opciones con volatilidad implícita válida");
  const expiration = expirations.find((e) => daysTo(e) >= MIN_DAYS_TO_EXPIRY) ?? expirations[0]!;
  const series = valid.filter((o) => o.expiration === expiration);
  const atmStrike = series.reduce(
    (best, o) => (Math.abs(o.strike_price - spot) < Math.abs(best - spot) ? o.strike_price : best),
    series[0]!.strike_price,
  );
  const atm = series.filter((o) => o.strike_price === atmStrike);
  const iv = atm.reduce((s, o) => s + o.implied_volatility!, 0) / atm.length;
  return { spot, atmStrike, expiration, daysToExpiry: Math.round(daysTo(expiration)), iv };
}

export function curveSummary(curve: IolYieldCurve) {
  const points = (curve.points ?? [])
    .filter((p) => typeof p.tir === "number" && Number.isFinite(p.tir) && (p.state ?? "fitted") === "fitted")
    .sort((a, b) => a.days - b.days)
    .map((p) => ({ ticker: p.ticker, days: p.days, tirPct: round(p.tir! * 100, 2) }));
  if (points.length < 2) throw new HttpError(502, "get_yield_curve no trajo puntos suficientes para la curva");
  const shortRatePct = points[0]!.tirPct;
  const longRatePct = points[points.length - 1]!.tirPct;
  const diff = longRatePct - shortRatePct;
  const slope: CurveSlope = Math.abs(diff) < FLAT_SLOPE_PP ? "plana" : diff > 0 ? "positiva" : "invertida";
  return { points, shortRatePct, longRatePct, slope };
}

export function buildMarketView(chain: IolOptionsChain, curve: IolYieldCurve, now = new Date()): MarketView {
  const o = atmImpliedVol(chain, now);
  const c = curveSummary(curve);
  const impliedVolPct = round(o.iv * 100);
  const impliedMove30dPct = round(o.iv * Math.sqrt(30 / 365) * 100);
  const first = c.points[0]!;
  const last = c.points[c.points.length - 1]!;

  const curveText =
    c.slope === "positiva"
      ? "el mercado pide más tasa para prestar a plazo largo: descuenta tasas o inflación más altas más adelante, o cobra una prima por el riesgo de esperar."
      : c.slope === "invertida"
        ? "el mercado paga más tasa en lo corto que en lo largo: espera que las tasas bajen, algo típico de momentos de tensión de corto plazo."
        : "el mercado no espera grandes cambios de tasa entre lo corto y lo largo.";

  const readout = [
    `Las opciones de ${chain.underlying || MARKET_VIEW_UNDERLYING} descuentan una volatilidad de ${pct(impliedVolPct)} anual: el mercado espera que la acción se mueva ±${pct(impliedMove30dPct)} en los próximos 30 días (un desvío, unas 2 de cada 3 veces).`,
    `La curva de tasa fija en pesos tiene pendiente ${c.slope}: ${pct(first.tirPct)} de TIR a ${first.days} días y ${pct(last.tirPct)} a ${last.days} días; ${curveText}`,
    `Comparalo con el escenario histórico: si la caída de esa crisis es mucho mayor que ±${pct(impliedMove30dPct)}, es un evento de cola que hoy el mercado no está descontando.`,
  ];

  return {
    asOf: now.toISOString(),
    options: {
      underlying: chain.underlying || MARKET_VIEW_UNDERLYING,
      spot: o.spot,
      atmStrike: o.atmStrike,
      expiration: o.expiration.slice(0, 10),
      daysToExpiry: o.daysToExpiry,
      impliedVolPct,
      impliedMove30dPct,
      source: "get_options_chain",
    },
    curve: {
      curveId: curve.curve_id ?? MARKET_VIEW_CURVE,
      label: curve.label ?? "Pesos · tasa fija · soberana",
      ...c,
      source: "get_yield_curve",
    },
    readout,
  };
}

async function mcp<T>(deps: RouteDeps, tool: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await deps.mcp.callTool<T>(tool, args);
  } catch (err) {
    throw new HttpError(502, err instanceof Error ? err.message : String(err));
  }
}

export function marketViewRoutes(deps: RouteDeps) {
  return new Hono().get("/market-view", async (c) => {
    const [chain, curve] = await Promise.all([
      mcp<IolOptionsChain>(deps, "get_options_chain", { symbol: MARKET_VIEW_UNDERLYING }),
      mcp<IolYieldCurve>(deps, "get_yield_curve", { curve_id: MARKET_VIEW_CURVE }),
    ]);
    // Los días al vencimiento se cuentan desde la hora de la curva (en vivo es "ahora"; con fixtures, la hora en que se grabaron).
    const asOf = curve.as_of && !Number.isNaN(Date.parse(curve.as_of)) ? new Date(curve.as_of) : new Date();
    return c.json(buildMarketView(chain, curve, asOf));
  });
}
