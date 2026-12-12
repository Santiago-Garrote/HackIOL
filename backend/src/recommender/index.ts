import type { Option, RecommendRequest, RecommendResponse } from "../contracts.js";
import { HttpError } from "../http-error.js";
import type { McpClient } from "../mcp/types.js";
import { addStep, getTrace, startTrace } from "../traces/store.js";
import { now } from "../util.js";
import { applyAdjustments } from "./adjustments.js";
import { groupByProfile } from "./groups.js";
import { applyTaxes, fecha, missingTaxReason } from "./taxes.js";
import { loadTaxRules, type LoadedTaxRules } from "./tax-rules-source.js";
import { buildBondArsOption } from "./options/bond-ars.js";
import { buildBondUsdOption } from "./options/bond-usd.js";
import { buildCaucionOption } from "./options/caucion.js";
import { buildCclOption } from "./options/ccl.js";
import { UNKNOWN_FEE_RATE, feePercent, loadFeeRate, type FeeRate } from "./options/fee-rate.js";
import { FEE_UNKNOWN_TEXT, hasUnknownFee } from "./options/fees.js";
import { buildFciOption } from "./options/fci.js";
import { buildLecapOption } from "./options/lecap.js";
import { buildMepOption, getMepRate } from "./options/mep.js";
import { parseIntent, type Intent } from "./parse.js";
import { comparableNetArs } from "./ranker.js";
import { rankWithRiskContext } from "./risk-context.js";
import { rememberOptions } from "./store.js";
import { MarketDiscovery } from "./market-discovery.js";
import { tracedMcp } from "./traced-mcp.js";

type Builder = (intent: Intent, mcp: McpClient, traceId: string, fee: FeeRate, discovery: MarketDiscovery) => Promise<Option | null>;

/** `discardPrefix`: cómo empiezan los pasos `alternatives` con los que cada builder explica un descarte. */
const BUILDERS: Array<{ name: string; discardPrefix: string; build: Builder }> = [
  { name: "caución", discardPrefix: "Caución descartada: ", build: buildCaucionOption },
  { name: "LECAP", discardPrefix: "LECAP descartada: ", build: buildLecapOption },
  { name: "dólar MEP", discardPrefix: "MEP descartada: ", build: buildMepOption },
  { name: "FCI money market", discardPrefix: "FCI descartado: ", build: (intent, mcp, traceId) => buildFciOption(intent, mcp, traceId) },
  { name: "bono en pesos", discardPrefix: "Bono en pesos descartado: ", build: buildBondArsOption },
  { name: "bono en dólares", discardPrefix: "Bono en dólares descartado: ", build: buildBondUsdOption },
  { name: "dólar CCL", discardPrefix: "CCL descartada: ", build: buildCclOption },
];

/**
 * Los ids de los builders son legibles pero fijos ("opt-caucion"); el store los guarda por id, así que
 * dos recomendaciones se pisarían y stress/ejecutar podría usar una opción que el usuario no vio.
 * Se les agrega el id de la traza de esta recomendación.
 */
export function uniqueOptionId(id: string, traceId: string): string {
  return `${id}-${traceId.replace(/^trace[-_]?/, "")}`;
}

const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

/**
 * Punto de entrada del Recomendador: lo llama `POST /recommend`.
 * Texto → `parseIntent` → las opciones en paralelo → `rankOptions` → `RecommendResponse`.
 *
 * - Si el texto no alcanza, responde 422 con la repregunta en `error` (el frontend la muestra).
 * - Una opción que falla o no aplica no rompe la respuesta; si no queda ninguna, `options: []`.
 * - Si IOL no da el dólar MEP, se descarta la opción MEP y `mep` vale 0.
 *
 * Traza (#48): `trigger` (texto y perfil), `data` y `validation` por cada tool de IOL
 * (`tracedMcp`), `alternatives` (comparadas y descartadas con su motivo) y `decision`.
 */
export interface RecommendDeps {
  /** De dónde salen las reglas de impuestos (default: internet, o la última búsqueda guardada; si no, sin estimar). */
  loadTaxRules?: () => Promise<LoadedTaxRules>;
  /** Comisión por punta (default: la que IOL cobró en las últimas órdenes de la cuenta; sin muestra, sin informar). */
  loadFeeRate?: (mcp: McpClient) => Promise<FeeRate>;
}

export async function recommend(req: RecommendRequest, rawMcp: McpClient, deps: RecommendDeps = {}): Promise<RecommendResponse> {
  const parsed = parseIntent(req.text);
  if (!parsed.ok) throw new HttpError(422, parsed.question);
  const { intent } = parsed;

  // Si el pedido viene de otra traza (por ejemplo, un stress test), la nueva la enlaza (#87).
  const trace = startTrace("recommend", req.fromTraceId ? [req.fromTraceId] : []);
  const traceId = trace.id;
  const asOf = now();
  addStep(traceId, "trigger", `"${req.text}" · perfil ${req.profile}`, { text: req.text, profile: req.profile, intent });

  // La comisión sale de lo que informe IOL al validar cada orden o, si no, de las órdenes ya ejecutadas
  // de la cuenta (cache 1 h). Sin ninguna de las dos queda sin informar: no se inventa una tasa.
  const fee = await (deps.loadFeeRate ?? loadFeeRate)(tracedMcp(rawMcp, traceId)).catch(() => UNKNOWN_FEE_RATE);
  traceFeeRate(traceId, fee);
  const mcp = tracedMcp(rawMcp, traceId, fee);
  // Curvas y par de dólar se descubren una vez por recomendación y las comparten todas las opciones.
  const discovery = new MarketDiscovery(mcp, traceId);
  // Las reglas de impuestos se buscan en paralelo con IOL; si algo falla, los impuestos quedan sin estimar.
  const taxRulesP = (deps.loadTaxRules ?? (() => loadTaxRules()))().catch(() => null);
  const [mepRate, ...built] = await Promise.all([
    getMepRate(mcp, discovery).catch((err: unknown) => {
      addStep(traceId, "alternatives", "MEP descartada: IOL no dio el dólar MEP", { error: errorText(err) });
      return null;
    }),
    ...BUILDERS.map(({ name, build }) =>
      build(intent, mcp, traceId, fee, discovery).then((o) => (o ? { ...o, id: uniqueOptionId(o.id, traceId) } : o)).catch((err: unknown) => {
        addStep(traceId, "alternatives", `Opción ${name} descartada: falló al consultar IOL`, { error: errorText(err) });
        return null;
      }),
    ),
  ]);

  // Sin dólar MEP no podemos comparar una opción en dólares con las de pesos.
  const usable = built.filter((o): o is Option => o != null && (mepRate != null || o.finalAmount.currency === "ARS"));
  const mep = mepRate ?? 0;
  const taxRules = (await taxRulesP) ?? null;
  traceTaxRules(traceId, taxRules);
  // El ranking es siempre antes de impuestos: así una opción con el impuesto sin estimar no le gana
  // a otra solo porque a la otra sí se le restó.
  const options = applyTaxes(
    rankWithRiskContext(applyAdjustments(usable, { mep }), { profile: req.profile, mep }, req.riskContext, traceId),
    { mep },
    taxRules ?? { rules: {}, reason: "busqueda-fallo" },
  );

  traceAlternatives(traceId, built, options, mep);
  traceDecision(traceId, options, req, mep);
  rememberOptions(options);

  return { intent, options, mep, asOf, traceId, groups: groupByProfile(options) };
}

function traceFeeRate(traceId: string, fee: FeeRate): void {
  const summary =
    fee.source === "iol"
      ? `Comisión por punta: ${feePercent(fee)}, calculada con ${fee.sample} ${fee.sample === 1 ? "orden real" : "órdenes reales"} de la cuenta (get_order_status)`
      : `Comisión por punta sin medir: no hay órdenes ejecutadas de la cuenta para calcularla. Se usa la que informe IOL al validar cada orden; si no la informa, queda "${FEE_UNKNOWN_TEXT}" y no se resta`;
  addStep(traceId, "data", summary, { feeRate: fee });
}

function traceTaxRules(traceId: string, loaded: LoadedTaxRules | null): void {
  if (loaded?.source === "internet") {
    const urls = loaded.citations.map((c) => c.url);
    const origin = loaded.persisted ? `guardadas de la búsqueda del ${fecha(loaded.asOf)}` : `buscadas en internet el ${fecha(loaded.asOf)}`;
    const missing = loaded.missing.length ? `; sin estimar: ${loaded.missing.join(", ")} (la búsqueda no trajo una regla válida)` : "";
    addStep(
      traceId,
      "data",
      `Reglas de impuestos ${origin} (${loaded.fromInternet.join(", ")})${missing}${urls.length ? `: ${urls.join(", ")}` : ""}`,
      {
        taxRules: {
          source: "internet",
          persisted: Boolean(loaded.persisted),
          asOf: loaded.asOf,
          fromInternet: loaded.fromInternet,
          missing: loaded.missing,
          citations: loaded.citations,
        },
      },
    );
  } else {
    const reason = loaded?.reason ?? "busqueda-fallo";
    const why = missingTaxReason("caucion", { rules: {}, reason });
    addStep(traceId, "data", `Impuestos sin estimar: ${why}; ninguna opción tiene impuesto restado y el ranking es antes de impuestos`, {
      taxRules: { source: "ninguna", reason, asOf: loaded?.asOf ?? now() },
    });
  }
}

function traceAlternatives(traceId: string, built: Array<Option | null>, ranked: Option[], mep: number): void {
  const steps = getTrace(traceId)?.steps ?? [];
  const discarded = BUILDERS.flatMap(({ name, discardPrefix }, i) => {
    const option = built[i];
    if (option && ranked.some((o) => o.id === option.id)) return [];
    if (option) return [{ option: name, reason: "no se puede comparar en pesos sin el dólar MEP" }];
    const step = [...steps].reverse().find((s) => s.step === "alternatives" && s.summary.startsWith(discardPrefix));
    const failed = [...steps].reverse().find((s) => s.step === "alternatives" && s.summary.startsWith(`Opción ${name} descartada`));
    const reason = step?.summary.slice(discardPrefix.length) ?? (failed ? "falló al consultar IOL" : "no aplica a este pedido");
    return [{ option: name, reason }];
  });
  const compared = ranked.map((o, rank) => ({
    rank: rank + 1,
    id: o.id,
    instrument: o.instrument,
    finalAmount: o.finalAmount,
    fees: o.fees,
    riskLevel: o.riskLevel,
    netArs: Math.round(comparableNetArs(o, mep) * 100) / 100,
  }));
  const summary =
    `${compared.length} ${compared.length === 1 ? "opción comparada" : "opciones comparadas"}` +
    (discarded.length ? `; descartadas: ${discarded.map((d) => `${d.option} (${d.reason})`).join(", ")}` : "");
  addStep(traceId, "alternatives", summary, { compared, discarded, mep });
}

function traceDecision(traceId: string, ranked: Option[], req: RecommendRequest, mep: number): void {
  const [top, second] = ranked;
  if (!top) {
    addStep(traceId, "decision", "Sin recomendación: ninguna opción aplica a este monto y plazo", { profile: req.profile });
    return;
  }
  const topNet = comparableNetArs(top, mep);
  const why = second
    ? `es la que más te deja en pesos: ${pesos(topNet)} neto, ${pesos(topNet - comparableNetArs(second, mep))} más que ${second.title}`
    : `es la única opción que se pudo comparar (${pesos(topNet)} neto en pesos)`;
  addStep(traceId, "decision", `Primera: ${top.title}, porque ${why}`, {
    optionId: top.id,
    profile: req.profile,
    netArs: Math.round(topNet * 100) / 100,
    rule: "Mayor resultado neto en pesos antes de impuestos (las opciones en dólares al MEP de hoy); a igual resultado, la de menor riesgo para el perfil.",
    taxes: ranked.some((o) => o.risks.some((r) => r.startsWith("Impuestos sin estimar")))
      ? "Hay opciones con impuestos sin estimar: se comparan todas en bruto (antes de impuestos), así ninguna gana por no tener el impuesto restado."
      : "Se comparan todas antes de impuestos; el impuesto estimado de cada una está en su explicación.",
    fees: ranked.some((o) => hasUnknownFee(o.risks))
      ? `Hay opciones con la comisión sin informar (${ranked.filter((o) => hasUnknownFee(o.risks)).map((o) => o.instrument).join(", ")}): IOL la informa al validar. No se resta ni se inventa una tasa, así que esas opciones se comparan antes de esa comisión.`
      : "Todas las comisiones salen de IOL (informadas al validar o medidas en las órdenes de la cuenta).",
    ranking: ranked.map((o) => o.id),
  });
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
