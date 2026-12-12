import { askWithWebSearch, extractJson, type WebCitation, type WebSearchOptions } from "../ai/web-search.js";
import type { ScenarioTone } from "../contracts.js";
import { ASSET_CLASSES, type AssetClass } from "./proxies.js";
import { allCrises, getCrisis, rememberCrisis, type Crisis } from "./crises.js";
import { clip, SITUATION_TEXT_MAX_CHARS as SHORT } from "./outlook.js";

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
  tone?: unknown;
}

const TONES: readonly ScenarioTone[] = ["negativa", "positiva", "mixta"];
const toTone = (t: unknown): ScenarioTone | undefined => (TONES.includes(t as ScenarioTone) ? (t as ScenarioTone) : undefined);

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
      summary: typeof p.summary === "string" ? clip(p.summary, SHORT) : "",
      tags: Array.isArray(p.tags) ? p.tags.map(String).slice(0, 10) : [],
      ...(toTone(p.tone) ? { tone: toTone(p.tone) } : {}),
    },
    reason: clip(typeof p.reason === "string" && p.reason.trim() ? p.reason : `Lo más parecido que encontramos: ${p.name}`, SHORT),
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
          `Si uno de ellos es el mejor antecedente, respondé SOLO {"reuse": "<id>", "reason": "por qué se parece, una frase corta en castellano rioplatense, máximo ${SHORT} caracteres"}.`,
          "Si no, buscá otro.",
        ]
      : []),
    "",
    `Respondé SOLO con JSON: {"id": "slug-corto", "name": "nombre corto, máximo 40 caracteres", "date": "YYYY-MM-DD", "window": {"from": "YYYY-MM-DD", "to": "YYYY-MM-DD"}, "summary": "qué pasó, máximo ${SHORT} caracteres", "tags": ["..."], "reason": "por qué se parece al titular, máximo ${SHORT} caracteres, castellano rioplatense"}.`,
    "summary y reason: una sola línea cada uno, sin fuentes, sin fechas repetidas y sin aclaraciones.",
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
    const why = typeof proposal?.reason === "string" && proposal.reason.trim() ? clip(proposal.reason, SHORT) : `Se parece a ${reused.name}`;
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

// ---------- Tres situaciones parecidas + alcance ----------

/** Una fila actual (posición u opción) que la IA ve para decidir el alcance. */
export interface ScopeRow {
  label: string;
  symbol?: string;
  assetClass?: string;
  sector?: string;
}

/** Alcance tal como lo propuso la IA; se valida contra las filas reales en `scope.ts`. */
export interface ScopeProposal {
  assetClasses?: unknown;
  symbols?: unknown;
  reason?: unknown;
}

export interface Situation {
  crisis: Crisis;
  reason: string;
  tone: ScenarioTone;
  /** true si la IA reutilizó una crisis ya encontrada (memoria del KV). */
  reused?: boolean;
}

export interface SituationsDiscovery {
  /** La primera situación (la más parecida), por compatibilidad con `Discovery`. */
  crisis: Crisis;
  /** Hasta 3, de la más parecida a la menos; distintas entre sí. */
  situations: Situation[];
  sources: WebCitation[];
  scope?: ScopeProposal;
  /**
   * Lo que el usuario dijo que tiene ("tengo todo en Nvidia y TSMC"), ya como tickers de BYMA y
   * validado con `toMentioned`. Si viene, se estresa esa cartera hipotética en vez de la real.
   */
  mentioned?: MentionedHolding[];
}

/** Un activo que el usuario nombró como propio. `USD` = dólares (MEP); `PESOS` = plazo fijo o pesos. */
export interface MentionedHolding {
  label: string;
  symbol: string;
  assetClass: AssetClass;
}

export const MAX_MENTIONED = 5;
const TICKER = /^[A-Z0-9.]{1,10}$/;

/**
 * Valida lo que la IA dijo que el usuario tiene: ticker de BYMA (`^[A-Z0-9.]{1,10}$`), clase
 * conocida, sin repetidos y como mucho `MAX_MENTIONED`. Lo inválido se descarta.
 */
export function toMentioned(raw: unknown): MentionedHolding[] {
  if (!Array.isArray(raw)) return [];
  const out: MentionedHolding[] = [];
  for (const m of raw) {
    if (out.length >= MAX_MENTIONED) break;
    if (!m || typeof m !== "object") continue;
    const r = m as { label?: unknown; symbol?: unknown; assetClass?: unknown };
    const symbol = typeof r.symbol === "string" ? r.symbol.trim().toUpperCase() : "";
    const assetClass = typeof r.assetClass === "string" ? r.assetClass.trim().toLowerCase() : "";
    if (!TICKER.test(symbol) || !ASSET_CLASSES.includes(assetClass as AssetClass)) continue;
    if (out.some((o) => o.symbol === symbol)) continue;
    const label = typeof r.label === "string" && r.label.trim() ? r.label.trim().slice(0, 60) : symbol;
    out.push({ label, symbol, assetClass: assetClass as AssetClass });
  }
  return out;
}

export type SituationsResult = SituationsDiscovery | NoDiscovery;

const situationsCache = new Map<string, SituationsResult>();

function situationsPrompt(headline: string, rows: ScopeRow[]): string {
  const known = allCrises().map((c) => ({ id: c.id, name: c.name, date: c.date, summary: c.summary, ...(c.tone ? { tone: c.tone } : {}) }));
  return [
    `Titular: "${headline}"`,
    "",
    "Buscá en internet las TRES situaciones históricas del mercado argentino (o globales con fuerte impacto en Argentina), desde el año 2000, más parecidas a este titular.",
    "Si el usuario dice que tiene activos globales (CEDEARs como NVDA o TSM), también valen episodios globales con fuerte impacto en esos activos aunque no sean argentinos: se miden con sus precios en BYMA.",
    "No tienen que ser catástrofes: pueden ser positivas (un rally, una baja de tasas, un acuerdo de deuda) o mixtas, lo que de verdad se parezca más.",
    "Que sean distintas entre sí (no tres ventanas del mismo evento). Ordenalas de la más parecida a la menos.",
    "Para cada una elegí una ventana de mercado de 2 a 8 semanas alrededor del evento para medir cómo se movieron acciones y bonos argentinos.",
    'Para cada una indicá "tone": "negativa" | "positiva" | "mixta" según cómo le fue al mercado argentino.',
    ...(known.length
      ? [
          `Estos episodios ya los encontramos antes; si alguno sirve, usalo como {"reuse": "<id>", "tone": "...", "reason": "máximo ${SHORT} caracteres"}:`,
          JSON.stringify(known),
        ]
      : []),
    "",
    "Además decidí el ALCANCE: qué filas de la cartera toca el titular. Filas actuales de su cartera real en IOL (ojo: el usuario puede estar describiendo otra cartera, hipotética):",
    JSON.stringify(rows.map((r) => ({ label: r.label, symbol: r.symbol, assetClass: r.assetClass, ...(r.sector ? { sector: r.sector } : {}) }))),
    "Clases posibles: accion, bono_usd, cedear, pesos. Si el titular habla de deuda, default, bonos, riesgo país o canje → bonos (bono_usd y, si hay, bonos/LECAP en pesos);",
    'de "el dólar" o devaluación → lo expuesto al dólar; de tasas → pesos/renta fija; de una empresa o ticker → ese símbolo; de un sector → los símbolos de ese sector.',
    'Si el titular es general (elecciones, "crisis") dejá assetClasses y symbols vacíos: se estresa todo.',
    "",
    "",
    'CARTERA MENCIONADA: si el usuario dice qué tiene o pregunta por activos puntuales que posee ("tengo todo en Nvidia y TSMC", "tengo dólares", "tengo plazo fijo"), listalos en "mentioned" como tickers de BYMA operables en IOL:',
    "CEDEARs (NVDA, TSM, AAPL, MSFT…) → cedear; acciones locales (GGAL, YPFD…) → accion; bonos (AL30, GD30…) → bono_usd; dólares → {\"symbol\": \"USD\", \"assetClass\": \"bono_usd\"}; plazo fijo o pesos → {\"symbol\": \"PESOS\", \"assetClass\": \"pesos\"}.",
    'Como mucho 5. Si el usuario no dice qué tiene, dejá "mentioned": [].',
    "",
    `Respondé SOLO con JSON: {"situations": [{"id": "slug-corto", "name": "nombre corto, máximo 40 caracteres", "date": "YYYY-MM-DD", "window": {"from": "YYYY-MM-DD", "to": "YYYY-MM-DD"}, "summary": "qué pasó, máximo ${SHORT} caracteres", "tags": ["..."], "tone": "negativa", "reason": "por qué se parece al titular, máximo ${SHORT} caracteres, castellano rioplatense"}], "scope": {"assetClasses": [], "symbols": [], "reason": "una frase corta, máximo ${SHORT} caracteres"}, "mentioned": [{"label": "Nvidia", "symbol": "NVDA", "assetClass": "cedear"}]}.`,
    "Textos (summary, reason): una sola línea cada uno, directos, sin fuentes, sin repetir fechas y sin aclaraciones: se muestran en una tarjeta chica.",
    'Si no hay ningún antecedente razonable, respondé {"situations": [], "reason": "por qué"}. No inventes fechas.',
  ].join("\n");
}

const MIN_GAP_DAYS = 60;

/**
 * Busca hasta 3 situaciones históricas parecidas al titular (buenas, malas o mixtas) y el alcance
 * del estrés, en UNA llamada a Claude con búsqueda web. Cada situación se valida con `toCrisis` y se
 * guarda con `rememberCrisis`; se descartan duplicados (mismo id o ventanas casi iguales). Sin IA,
 * sin resultado o con error devuelve `crisis: null` como `discoverCrisis`.
 */
export async function discoverSituations(
  headline: string,
  opts: WebSearchOptions & { today?: Date; rows?: ScopeRow[] } = {},
): Promise<SituationsResult> {
  const { rows = [], today, ...web } = opts;
  const key = `${normalize(headline)}|${rows.map((r) => `${r.symbol ?? r.label}:${r.assetClass ?? ""}`).join(",")}`;
  const hit = situationsCache.get(key);
  if (hit) return hit;
  let answer;
  try {
    answer = await askWithWebSearch(situationsPrompt(headline, rows), { maxUses: 5, maxTokens: 2500, timeoutMs: 60_000, ...web });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { crisis: null, reason: `La búsqueda del antecedente en internet falló (${msg})`, cause: "error" };
  }
  if (!answer) return { crisis: null, reason: NO_AI_REASON, cause: "sin-ia" };

  const json = extractJson<{ situations?: unknown; scope?: unknown; reason?: unknown; mentioned?: unknown }>(answer.text);
  const list = Array.isArray(json?.situations) ? (json.situations as Proposal[]) : [];
  const situations: Situation[] = [];
  for (const p of list) {
    if (situations.length >= 3) break;
    if (!p || typeof p !== "object") continue;
    let s: Situation | null = null;
    const reused = typeof p.reuse === "string" ? getCrisis(p.reuse) : undefined;
    if (reused) {
      const why = typeof p.reason === "string" && p.reason.trim() ? clip(p.reason, SHORT) : `Se parece a ${reused.name}`;
      // Crisis guardadas antes de este límite pueden tener un summary largo: se recorta al mostrarlas.
      s = { crisis: { ...reused, summary: clip(reused.summary, SHORT) }, reason: why, tone: toTone(p.tone) ?? reused.tone ?? "mixta", reused: true };
    } else {
      const valid = toCrisis(p, today);
      if (valid) s = { crisis: valid.crisis, reason: valid.reason, tone: valid.crisis.tone ?? "mixta" };
    }
    if (!s) continue;
    const dup = situations.some(
      (o) => o.crisis.id === s!.crisis.id || Math.abs(Date.parse(o.crisis.date) - Date.parse(s!.crisis.date)) / 86_400_000 < MIN_GAP_DAYS,
    );
    if (dup) continue;
    if (!s.reused) rememberCrisis(s.crisis);
    situations.push(s);
  }

  let found: SituationsResult;
  if (situations.length) {
    const scope = json?.scope && typeof json.scope === "object" ? (json.scope as ScopeProposal) : undefined;
    const mentioned = toMentioned(json?.mentioned);
    found = {
      crisis: situations[0].crisis,
      situations,
      sources: answer.citations,
      ...(scope ? { scope } : {}),
      ...(mentioned.length ? { mentioned } : {}),
    };
  } else {
    const why = typeof json?.reason === "string" && json.reason.trim() ? `: ${json.reason.trim()}` : "";
    found = { crisis: null, reason: `${NOT_FOUND_REASON}${why}`, cause: "sin-antecedente" };
  }
  situationsCache.set(key, found);
  return found;
}

/** Solo para tests. */
export function clearDiscoveryCache(): void {
  cache.clear();
  situationsCache.clear();
}
