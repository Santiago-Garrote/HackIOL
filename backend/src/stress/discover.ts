import { askWithWebSearch, extractJson, type WebCitation, type WebSearchOptions } from "../ai/web-search.js";
import { allCrises, getCrisis, rememberCrisis, type Crisis } from "./crises.js";

/**
 * Único camino para encontrar el antecedente de un titular: Claude con búsqueda en internet
 * (API key o `CLAUDE_CLI=1` en local). No hay catálogo fijo. La IA ve las crisis que ya encontró
 * antes (persistidas en el KV) y puede reutilizar una o buscar otra. Solo propone el evento y su
 * ventana de fechas, que se validan acá; los shocks se miden con `get_price_history` de IOL.
 */
export interface Discovery {
  crisis: Crisis;
  reason: string;
  sources: WebCitation[];
  /** true si la IA eligió una crisis ya encontrada antes (memoria del KV). */
  reused?: boolean;
}

/** Sin antecedente: no hay IA, la búsqueda no encontró nada o falló. Nunca se inventan fechas. */
export interface NoDiscovery {
  crisis: null;
  reason: string;
  cause: "sin-ia" | "sin-antecedente" | "error";
}

export type DiscoveryResult = Discovery | NoDiscovery;

export const NO_AI_REASON =
  "No hay IA configurada: definí ANTHROPIC_API_KEY (o CLAUDE_CLI=1 en local) para buscar el antecedente en internet";
export const NOT_FOUND_REASON = "No se encontró un antecedente histórico parecido a este titular";

/** IOL no tiene historia útil antes de esto. */
const MIN_DATE = "2000-01-01";
const MAX_WINDOW_DAYS = 120;

const cache = new Map<string, DiscoveryResult>();

const normalize = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

const slug = (s: string) =>
  normalize(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "crisis";

interface Proposal {
  reuse?: unknown;
  id?: unknown;
  name?: unknown;
  date?: unknown;
  window?: { from?: unknown; to?: unknown };
  summary?: unknown;
  tags?: unknown;
  reason?: unknown;
}

/** Valida lo que propuso el modelo; `null` si algo no cierra. */
export function toCrisis(p: Proposal | null, today = new Date()): { crisis: Crisis; reason: string } | null {
  if (!p || typeof p.name !== "string" || !p.name.trim()) return null;
  const date = p.date;
  const from = p.window?.from;
  const to = p.window?.to;
  if (!isDate(date) || !isDate(from) || !isDate(to)) return null;
  const todayIso = today.toISOString().slice(0, 10);
  if (from < MIN_DATE || to > todayIso || !(from <= date && date <= to)) return null;
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_WINDOW_DAYS) return null;
  const id = `web-${slug(typeof p.id === "string" && p.id ? p.id : `${p.name}-${date.slice(0, 4)}`)}`;
  return {
    crisis: {
      id,
      name: p.name.trim(),
      date,
      window: { from, to },
      summary: typeof p.summary === "string" ? p.summary : "",
      tags: Array.isArray(p.tags) ? p.tags.map(String).slice(0, 10) : [],
    },
    reason: typeof p.reason === "string" && p.reason.trim() ? p.reason.trim() : `Lo más parecido que encontramos en internet: ${p.name}`,
  };
}

function prompt(headline: string): string {
  const known = allCrises().map((c) => ({ id: c.id, name: c.name, date: c.date, summary: c.summary }));
  return [
    `Titular: "${headline}"`,
    "",
    "Buscá en internet el episodio histórico del mercado argentino (o global con fuerte impacto en Argentina) más parecido a este titular, a partir del año 2000.",
    "Elegí una ventana de mercado de 2 a 8 semanas alrededor del evento, en días hábiles, para medir cómo se movieron las acciones y los bonos argentinos.",
    ...(known.length
      ? [
          "Estos episodios ya los encontramos en búsquedas anteriores:",
          JSON.stringify(known),
          'Si uno de ellos es el mejor antecedente, respondé SOLO {"reuse": "<id>", "reason": "por qué se parece, una frase en castellano rioplatense"}.',
          "Si no, buscá otro.",
        ]
      : []),
    "",
    'Respondé SOLO con JSON: {"id": "slug-corto", "name": "...", "date": "YYYY-MM-DD", "window": {"from": "YYYY-MM-DD", "to": "YYYY-MM-DD"}, "summary": "qué pasó, una frase", "tags": ["..."], "reason": "por qué se parece al titular, una frase en castellano rioplatense"}.',
    'Si no hay ningún antecedente razonable, respondé {"name": null, "reason": "por qué"}. No inventes fechas.',
  ].join("\n");
}

/**
 * Busca el antecedente del titular. Sin IA (`sin-ia`), sin resultado válido (`sin-antecedente`) o
 * con la API caída (`error`) devuelve `crisis: null` con el motivo: el llamador responde
 * `noPrecedent`. Solo se cachean los resultados de búsquedas que respondieron.
 */
export async function discoverCrisis(headline: string, opts: WebSearchOptions & { today?: Date } = {}): Promise<DiscoveryResult> {
  const key = normalize(headline);
  const hit = cache.get(key);
  if (hit) return hit;
  let answer;
  try {
    answer = await askWithWebSearch(prompt(headline), { maxUses: 3, ...opts });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { crisis: null, reason: `La búsqueda del antecedente en internet falló (${msg})`, cause: "error" };
  }
  if (!answer) return { crisis: null, reason: NO_AI_REASON, cause: "sin-ia" };

  const proposal = extractJson<Proposal>(answer.text);
  let found: DiscoveryResult;
  const reused = typeof proposal?.reuse === "string" ? getCrisis(proposal.reuse) : undefined;
  if (reused) {
    const why = typeof proposal?.reason === "string" && proposal.reason.trim() ? proposal.reason.trim() : `Se parece a ${reused.name}`;
    found = { crisis: reused, reason: why, sources: answer.citations, reused: true };
  } else {
    const valid = toCrisis(proposal, opts.today);
    if (valid) {
      rememberCrisis(valid.crisis);
      found = { ...valid, sources: answer.citations };
    } else {
      const why = typeof proposal?.reason === "string" && proposal.reason.trim() ? `: ${proposal.reason.trim()}` : "";
      found = { crisis: null, reason: `${NOT_FOUND_REASON}${why}`, cause: "sin-antecedente" };
    }
  }
  cache.set(key, found);
  return found;
}

/** Solo para tests. */
export function clearDiscoveryCache(): void {
  cache.clear();
}
