import type { InstrumentKind, RiskContext, StressResponse } from "./contracts";

/**
 * Del Stress test al Recomendador (#84): arma el `RiskContext` que acepta `/recommend`
 * (#82) a partir de un `StressResponse`, y lo lleva en la URL del Recomendador.
 *
 * Funciones puras, sin React: se prueban con `node --test src/lib/riskContext.test.mjs`.
 */

/** Parámetro de la URL del Recomendador que lleva el contexto de riesgo, en JSON. */
export const RISK_CONTEXT_PARAM = "escenario";

const normalize = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/**
 * Tipo de instrumento del Recomendador que corresponde a una clase de activo del
 * Stress test ("Bancos", "Bonos en dólares", "Dólar"…). Lo que no reconoce: si tiene
 * ticker lo cuenta como acción (la cartera estresada son sobre todo acciones); si no,
 * `undefined` y no suma shock.
 */
export function assetClassToKind(assetClass: string, symbol?: string): InstrumentKind | undefined {
  const c = normalize(assetClass);
  if (/cauci/.test(c)) return "caucion";
  if (/lecap|letra/.test(c)) return "lecap";
  if (/cedear/.test(c)) return "cedear";
  if (/\bfci\b|fondo/.test(c)) return "fci";
  if (/opcion/.test(c)) return "opcion";
  if (/bono|soberan|obligacion/.test(c)) return /peso|\bcer\b|\bars\b/.test(c) ? "bono_ars" : "bono_usd";
  if (/dolar|\busd\b|\bmep\b|\bccl\b/.test(c)) return "mep";
  if (/accion|banco|energ|merval|petrol|utilit|telecom|construc|material|industria|sector/.test(c)) return "accion";
  return symbol ? "accion" : undefined;
}

/**
 * `StressResponse` → `RiskContext`: el análogo y, por cada tipo de instrumento, el
 * promedio de los shocks de las posiciones de ese tipo. Sin análogo no hay contexto.
 * Los activos sin datos (`noData`: sin precios de la crisis) no suman: su `shockPct` no es un
 * 0 % medido. Si ninguno tiene datos, el contexto va sin shocks y con `noPrecedent`, así el
 * Recomendador no reordena por un escenario que no pudimos medir.
 */
export function stressToRiskContext(res: StressResponse): RiskContext | null {
  if (!res.analog) return null;
  const measured = res.impacts.filter((i) => !i.noData);
  if (measured.length === 0) return { analogId: res.analog.id, analogName: res.analog.name, noPrecedent: true, shocks: {} };
  const sums: Partial<Record<InstrumentKind, { total: number; n: number }>> = {};
  for (const impact of measured) {
    if (!Number.isFinite(impact.shockPct)) continue;
    const kind = assetClassToKind(impact.assetClass, impact.symbol);
    if (!kind) continue;
    const acc = (sums[kind] ??= { total: 0, n: 0 });
    acc.total += impact.shockPct;
    acc.n += 1;
  }
  const shocks: Partial<Record<InstrumentKind, number>> = {};
  for (const [kind, acc] of Object.entries(sums) as [InstrumentKind, { total: number; n: number }][]) {
    shocks[kind] = Math.round((acc.total / acc.n) * 10_000) / 10_000;
  }
  return { analogId: res.analog.id, analogName: res.analog.name, noPrecedent: res.noPrecedent, shocks };
}

/** Link al Recomendador con el contexto del escenario y la traza del stress test (#87). */
export function recommendHrefForStress(res: StressResponse): string {
  const params = new URLSearchParams({ desde: res.traceId });
  const rc = stressToRiskContext(res);
  if (rc) params.set(RISK_CONTEXT_PARAM, JSON.stringify(rc));
  return `/recomendador?${params.toString()}`;
}

/** Lee el contexto de la URL. Si falta o está mal formado devuelve `undefined` (no rompe la pantalla). */
export function parseRiskContextParam(raw: string | null | undefined): RiskContext | undefined {
  if (!raw) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const r = value as Record<string, unknown>;
  if (typeof r.analogId !== "string" || !r.analogId) return undefined;
  if (typeof r.analogName !== "string" || !r.analogName) return undefined;
  if (typeof r.noPrecedent !== "boolean") return undefined;
  if (typeof r.shocks !== "object" || r.shocks === null || Array.isArray(r.shocks)) return undefined;
  const shocks: Partial<Record<InstrumentKind, number>> = {};
  for (const [kind, shock] of Object.entries(r.shocks)) {
    if (typeof shock === "number" && Number.isFinite(shock)) shocks[kind as InstrumentKind] = shock;
  }
  return { analogId: r.analogId, analogName: r.analogName, noPrecedent: r.noPrecedent, shocks };
}

/** Cómo contar el shock de un tipo de instrumento en una frase (igual que el backend de #82). */
export function shockText(kind: InstrumentKind, rc: RiskContext): string {
  const shock = rc.shocks[kind];
  if (shock === undefined || !Number.isFinite(shock)) return "no tenemos un shock estimado para este tipo de instrumento";
  const pct = `${Math.round(Math.abs(shock) * 100)}%`;
  if (Math.round(shock * 100) === 0) return "mantendría su valor";
  return shock < 0 ? `perdería ${pct} de su valor` : `ganaría ${pct} de valor`;
}
