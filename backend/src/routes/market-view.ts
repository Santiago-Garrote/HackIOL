import { Hono } from "hono";
import { HttpError } from "../http-error.js";
import { MarketDiscovery } from "../recommender/market-discovery.js";
import type { RouteDeps } from "./deps.js";

/**
 * Visión implícita del mercado (#91): qué está descontando el mercado hoy, para mostrar al lado
 * del escenario histórico del Stress test. Dos lecturas, las dos de tools del MCP de IOL:
 *
 * - Volatilidad implícita de las opciones de la acción más grande de la cartera que tenga opciones
 *   (`get_portfolio` + `get_options_chain`). Si ninguna tiene, la acción con opciones más operada hoy
 *   entre `OPTION_UNDERLYING_CANDIDATES` (el MCP no lista qué acciones tienen opciones), validada con
 *   `get_asset_quote` (volumen) y `get_options_chain` (IV válida) → movimiento esperado a 30 días.
 * - Pendiente de la curva de tasa fija en pesos soberana que lista IOL (`get_yield_curves` → `get_yield_curve`).
 *
 * La forma de la respuesta es `MarketView` de `frontend/src/lib/modules/market-view.ts`.
 */

/**
 * Acciones de BCBA con opciones listadas. Solo se usan si ninguna acción de la cartera tiene opciones:
 * se ordenan por volumen de hoy (`get_asset_quote`) y gana la primera cuya cadena tenga IV válida.
 */
export const OPTION_UNDERLYING_CANDIDATES = ["GGAL", "YPFD", "PAMP", "BMA", "ALUA", "COME", "TXAR", "CEPU", "SUPV", "TGSU2", "BYMA", "METR", "CRES", "EDN", "TECO2", "LOMA"];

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
    /** Por qué este subyacente: de la cartera o el más operado de los candidatos. */
    underlyingReason?: string;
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

export function buildMarketView(
  chain: IolOptionsChain,
  curve: IolYieldCurve & { curve_id: string; label: string },
  now = new Date(),
): MarketView {
  if (!chain.underlying) throw new HttpError(502, "get_options_chain no dijo de qué acción son las opciones");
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
    `Las opciones de ${chain.underlying} descuentan una volatilidad de ${pct(impliedVolPct)} anual: el mercado espera que la acción se mueva ±${pct(impliedMove30dPct)} en los próximos 30 días (un desvío, unas 2 de cada 3 veces).`,
    `La curva de tasa fija en pesos tiene pendiente ${c.slope}: ${pct(first.tirPct)} de TIR a ${first.days} días y ${pct(last.tirPct)} a ${last.days} días; ${curveText}`,
    `Comparalo con el escenario histórico: si la caída de esa crisis es mucho mayor que ±${pct(impliedMove30dPct)}, es un evento de cola que hoy el mercado no está descontando.`,
  ];

  return {
    asOf: now.toISOString(),
    options: {
      underlying: chain.underlying,
      spot: o.spot,
      atmStrike: o.atmStrike,
      expiration: o.expiration.slice(0, 10),
      daysToExpiry: o.daysToExpiry,
      impliedVolPct,
      impliedMove30dPct,
      source: "get_options_chain",
    },
    curve: {
      curveId: curve.curve_id,
      label: curve.label,
      ...c,
      source: "get_yield_curve",
    },
    readout,
  };
}

interface PortfolioPosition {
  quantity: number;
  lot_price?: number;
  unit_price: number;
  asset: { symbol: string; type: string; units_per_lot?: number };
}

/**
 * Elige el subyacente: acciones de la cartera (`get_portfolio`) de mayor a menor valor, la primera
 * cuya cadena (`get_options_chain`) tenga IV válida. Si ninguna sirve, la más operada hoy de
 * `OPTION_UNDERLYING_CANDIDATES` con IV válida, y lo dice.
 */
async function pickUnderlying(deps: RouteDeps, now: Date): Promise<{ chain: IolOptionsChain; reason: string }> {
  let stocks: Array<{ symbol: string; value: number }> = [];
  try {
    const p = await deps.mcp.callTool<{ positions?: PortfolioPosition[] }>("get_portfolio");
    stocks = (p?.positions ?? [])
      .filter((x) => /ACCION/i.test(x.asset.type) && x.asset.symbol)
      .map((x) => ({
        symbol: x.asset.symbol,
        // unit_price es por unidad según IOL: no hace falta suponer las unidades por lote.
        value: x.quantity * x.unit_price,
      }))
      .sort((a, b) => b.value - a.value);
  } catch {
    stocks = [];
  }
  const tried: string[] = [];
  for (const s of stocks) {
    try {
      const chain = await deps.mcp.callTool<IolOptionsChain>("get_options_chain", { symbol: s.symbol });
      atmImpliedVol(chain, now);
      const skipped = tried.length ? ` (${tried.join(", ")} no tienen opciones con volatilidad implícita válida)` : "";
      return { chain: { ...chain, underlying: chain.underlying || s.symbol }, reason: `${s.symbol}: la acción más grande de tu cartera con opciones${skipped}` };
    } catch {
      tried.push(s.symbol);
    }
  }
  const why = stocks.length
    ? `ninguna acción de tu cartera (${tried.join(", ")}) tiene opciones con volatilidad implícita válida`
    : "tu cartera no tiene acciones";
  const discovery = new MarketDiscovery(deps.mcp);
  const candidates = OPTION_UNDERLYING_CANDIDATES.filter((s) => !tried.includes(s));
  const volumes = await Promise.all(
    candidates.map((symbol) =>
      discovery
        .quote(symbol)
        .then((q) => ({ symbol, volume: q.volume }))
        .catch(() => ({ symbol, volume: 0 })),
    ),
  );
  const ranked = volumes.filter((v) => v.volume > 0).sort((a, b) => b.volume - a.volume);
  for (const [i, c] of ranked.entries()) {
    try {
      const chain = await deps.mcp.callTool<IolOptionsChain>("get_options_chain", { symbol: c.symbol });
      atmImpliedVol(chain, now);
      const rank = i === 0 ? "la acción con opciones más operada hoy" : `la más operada hoy con IV válida (puesto ${i + 1} por volumen)`;
      return {
        chain: { ...chain, underlying: chain.underlying || c.symbol },
        reason: `${c.symbol} como referencia, ${rank} (${c.volume.toLocaleString("es-AR")} nominales): ${why}`,
      };
    } catch {
      continue;
    }
  }
  throw new HttpError(
    502,
    `IOL no dio opciones con volatilidad implícita válida: ${why}, y ninguna de las acciones con opciones operadas hoy (${ranked.map((r) => r.symbol).join(", ") || "ninguna con volumen"}) tiene IV válida`,
  );
}

export function marketViewRoutes(deps: RouteDeps) {
  return new Hono().get("/market-view", async (c) => {
    let found;
    try {
      found = await new MarketDiscovery(deps.mcp).curve("ars-fija");
    } catch (err) {
      throw new HttpError(502, err instanceof Error ? err.message : String(err));
    }
    if (!found.ok) throw new HttpError(502, found.reason);
    const curve = { ...(found.value.curve as IolYieldCurve), curve_id: found.value.curveId, label: found.value.label };
    // Los días al vencimiento se cuentan desde la hora de la curva (en vivo es "ahora").
    const asOf = curve.as_of && !Number.isNaN(Date.parse(curve.as_of)) ? new Date(curve.as_of) : new Date();
    const { chain, reason } = await pickUnderlying(deps, asOf);
    const view = buildMarketView(chain, curve, asOf);
    view.options.underlyingReason = reason;
    view.readout[0] = `${view.readout[0]} Subyacente elegido: ${reason}.`;
    return c.json(view);
  });
}
