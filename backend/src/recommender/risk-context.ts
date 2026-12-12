import type { InstrumentKind, Option, RiskContext } from "../contracts.js";
import { HttpError } from "../http-error.js";
import { addStep } from "../traces/store.js";
import { rankOptions, type RankContext } from "./ranker.js";

/**
 * Contexto de riesgo del Stress test en el Recomendador (#82). El Stress test (#84)
 * manda en `RecommendRequest.riskContext` el análogo histórico y el shock por tipo de
 * instrumento. Acá:
 *
 * - cada opción suma una línea en `risks` y en `explanation`: "Si se repite <análogo>, …";
 * - el ranker desempata por ese shock (va primero la que menos perdería), sin tocar
 *   ningún número de IOL;
 * - la traza suma un paso `reasoning`.
 *
 * Con `noPrecedent` en `true` lo aclaramos y no cambiamos el orden.
 */
export function rankWithRiskContext(
  options: ReadonlyArray<Option | null | undefined>,
  ctx: Omit<RankContext, "shocks">,
  riskContext: RiskContext | undefined,
  traceId: string,
): Option[] {
  if (!riskContext) return rankOptions(options, ctx);

  const penalize = !riskContext.noPrecedent;
  const ranked = rankOptions(options, penalize ? { ...ctx, shocks: riskContext.shocks } : ctx);
  const withLines = ranked.map((o) => {
    const line = riskLine(o, riskContext);
    return { ...o, risks: [...o.risks, line], explanation: `${o.explanation} ${line}` };
  });

  const steps = [
    riskContext.noPrecedent
      ? `El stress test no encontró un precedente histórico parecido (el más cercano es ${riskContext.analogName}): lo mostramos como referencia y no cambiamos el orden.`
      : `Escenario del stress test: ${riskContext.analogName}. A igual resultado y riesgo, va primero la opción que menos perdería si se repite.`,
    ...withLines.map((o) => `${o.title}: ${shockText(o.kind, riskContext)}`),
  ];
  addStep(traceId, "reasoning", `Contexto de riesgo del stress test: ${riskContext.analogName}`, {
    steps,
    riskContext,
    penalized: penalize,
  });
  return withLines;
}

const percent = (shock: number): string => `${Math.round(Math.abs(shock) * 100)}%`;

function shockText(kind: InstrumentKind, rc: RiskContext): string {
  const shock = rc.shocks[kind];
  if (shock === undefined || !Number.isFinite(shock)) return "no tenemos un shock estimado para este tipo de instrumento";
  if (Math.round(shock * 100) === 0) return "mantendría su valor";
  return shock < 0 ? `perdería ${percent(shock)} de su valor` : `ganaría ${percent(shock)} de valor`;
}

function riskLine(option: Option, rc: RiskContext): string {
  const base = `Si se repite ${rc.analogName}, esta opción ${shockText(option.kind, rc)}.`;
  return rc.noPrecedent ? `${base} Es solo una referencia: el stress test no encontró un precedente parecido.` : base;
}

/**
 * Valida `riskContext` del body de `POST /recommend`. Ausente o `null` → `undefined`;
 * mal formado → 400 con el motivo.
 */
export function parseRiskContext(raw: unknown): RiskContext | undefined {
  if (raw == null) return undefined;
  const bad = (why: string) => new HttpError(400, `"riskContext" inválido: ${why}`);
  if (typeof raw !== "object" || Array.isArray(raw)) throw bad("tiene que ser un objeto");
  const r = raw as Record<string, unknown>;
  if (typeof r.analogId !== "string" || !r.analogId) throw bad('falta "analogId"');
  if (typeof r.analogName !== "string" || !r.analogName) throw bad('falta "analogName"');
  if (typeof r.noPrecedent !== "boolean") throw bad('"noPrecedent" tiene que ser true o false');
  if (typeof r.shocks !== "object" || r.shocks == null || Array.isArray(r.shocks)) throw bad('"shocks" tiene que ser un objeto');
  const shocks: Partial<Record<InstrumentKind, number>> = {};
  for (const [kind, value] of Object.entries(r.shocks)) {
    if (typeof value !== "number" || !Number.isFinite(value)) throw bad(`el shock de "${kind}" tiene que ser un número`);
    shocks[kind as InstrumentKind] = value;
  }
  return { analogId: r.analogId, analogName: r.analogName, noPrecedent: r.noPrecedent, shocks };
}
