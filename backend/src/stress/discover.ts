import { askWithWebSearch, extractJson, type WebCitation, type WebSearchOptions } from "../ai/web-search.js";
import { allCrises, rememberCrisis, type Crisis } from "./crises.js";

/**
 * Cuando el titular no se parece a ninguna crisis del catálogo fijo, buscamos en internet
 * (Claude + web search) el antecedente histórico más parecido. La IA solo propone el evento y
 * su ventana de fechas: los shocks se siguen midiendo con `get_price_history` de IOL.
 */
export interface Discovery {
  crisis: Crisis;
  reason: string;
  sources: WebCitation[];
}

/** IOL no tiene historia útil antes de esto. */
const MIN_DATE = "2000-01-01";
const MAX_WINDOW_DAYS = 120;

const cache = new Map<string, Discovery | null>();

const normalize = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

const slug = (s: string) =>
  normalize(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "crisis";

interface Proposal {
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
  const known = allCrises().map((c) => `- ${c.name} (${c.date})`).join("\n");
  return [
    `Titular: "${headline}"`,
    "",
    "Buscá en internet el episodio histórico del mercado argentino (o global con fuerte impacto en Argentina) más parecido a este titular, a partir del año 2000.",
    "Elegí una ventana de mercado de 2 a 8 semanas alrededor del evento, en días hábiles, para medir cómo se movieron las acciones y los bonos argentinos.",
    "Estos episodios ya los tenemos; proponé otro solo si se parece más al titular:",
    known,
    "",
    'Respondé SOLO con JSON: {"id": "slug-corto", "name": "...", "date": "YYYY-MM-DD", "window": {"from": "YYYY-MM-DD", "to": "YYYY-MM-DD"}, "summary": "qué pasó, una frase", "tags": ["..."], "reason": "por qué se parece al titular, una frase en castellano rioplatense"}.',
    'Si no hay ningún antecedente razonable, respondé {"name": null}.',
  ].join("\n");
}

/**
 * Busca en internet un antecedente para el titular. `null` si no hay API key, si la búsqueda
 * falla o si la propuesta no valida: el llamador sigue con "sin precedente".
 */
export async function discoverCrisis(headline: string, opts: WebSearchOptions & { today?: Date } = {}): Promise<Discovery | null> {
  const key = normalize(headline);
  if (cache.has(key)) return cache.get(key) ?? null;
  let found: Discovery | null = null;
  try {
    const answer = await askWithWebSearch(prompt(headline), { maxUses: 3, ...opts });
    if (!answer) return null; // sin key: no cacheamos, puede aparecer después
    const valid = toCrisis(extractJson<Proposal>(answer.text), opts.today);
    if (valid) {
      rememberCrisis(valid.crisis);
      found = { ...valid, sources: answer.citations };
    }
  } catch {
    found = null;
  }
  cache.set(key, found);
  return found;
}

/** Solo para tests. */
export function clearDiscoveryCache(): void {
  cache.clear();
}
