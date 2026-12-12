import type { Option, RecommendRequest, RecommendResponse } from "../contracts.js";
import { HttpError } from "../http-error.js";
import type { McpClient } from "../mcp/types.js";
import { addStep, startTrace } from "../traces/store.js";
import { now } from "../util.js";
import { buildCaucionOption } from "./options/caucion.js";
import { buildLecapOption } from "./options/lecap.js";
import { buildMepOption, getMepRate } from "./options/mep.js";
import { parseIntent, type Intent } from "./parse.js";
import { rankOptions } from "./ranker.js";

type Builder = (intent: Intent, mcp: McpClient, traceId: string) => Promise<Option | null>;

const BUILDERS: Array<{ name: string; build: Builder }> = [
  { name: "caución", build: buildCaucionOption },
  { name: "LECAP", build: buildLecapOption },
  { name: "dólar MEP", build: buildMepOption },
];

/**
 * Punto de entrada del Recomendador: lo llama `POST /recommend`.
 * Texto → `parseIntent` → las opciones en paralelo → `rankOptions` → `RecommendResponse`.
 *
 * - Si el texto no alcanza, responde 422 con la repregunta en `error` (el frontend la muestra).
 * - Una opción que falla o no aplica no rompe la respuesta; si no queda ninguna, `options: []`.
 * - Si IOL no da el dólar MEP, se descarta la opción MEP y `mep` vale 0.
 */
export async function recommend(req: RecommendRequest, mcp: McpClient): Promise<RecommendResponse> {
  const parsed = parseIntent(req.text);
  if (!parsed.ok) throw new HttpError(422, parsed.question);
  const { intent } = parsed;

  const trace = startTrace("recommend");
  const traceId = trace.id;
  const asOf = now();

  const [mepRate, ...built] = await Promise.all([
    getMepRate(mcp).catch((err: unknown) => {
      addStep(traceId, "alternatives", "No se pudo obtener el dólar MEP de IOL", { error: errorText(err) });
      return null;
    }),
    ...BUILDERS.map(({ name, build }) =>
      build(intent, mcp, traceId).catch((err: unknown) => {
        addStep(traceId, "alternatives", `Opción ${name} descartada: falló al consultar IOL`, { error: errorText(err) });
        return null;
      }),
    ),
  ]);

  // Sin dólar MEP no podemos comparar una opción en dólares con las de pesos.
  const usable = built.filter((o): o is Option => o != null && (mepRate != null || o.finalAmount.currency === "ARS"));
  const mep = mepRate ?? 0;
  const options = rankOptions(usable, { profile: req.profile, mep });

  return { intent, options, mep, asOf, traceId };
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
