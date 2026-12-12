import type { InstrumentKind } from "../contracts.js";
import { askWithWebSearch, extractJson, type WebCitation, type WebSearchOptions } from "../ai/web-search.js";
import { claudeCliEnabled } from "../ai/claude-cli.js";
import { now } from "../util.js";
import { TAX_RULES, type TaxRule, type TaxRules } from "./taxes.js";

/**
 * Reglas de impuestos del Recomendador buscadas en internet (normativa vigente de ARCA/AFIP y la
 * ley de Ganancias), con fallback a la tabla fija `TAX_RULES`.
 *
 * - Sin `ANTHROPIC_API_KEY`, o si la API falla, devuelve la tabla fija tal cual (`source: "fija"`).
 * - Cada regla que llega se valida (clave conocida, alícuota entre 0 y 0,5, supuesto no vacío); la
 *   que no valida se queda con la regla fija.
 * - Cache en memoria con TTL (12 h por defecto) y una única request en vuelo a la vez.
 */

export interface LoadedTaxRules {
  rules: TaxRules;
  source: "internet" | "fija";
  citations: WebCitation[];
  asOf: string;
  /** Claves que vinieron de internet y pasaron la validación. */
  fromInternet: InstrumentKind[];
}

export interface LoadTaxRulesOptions extends Pick<WebSearchOptions, "apiKey" | "fetchImpl" | "model" | "timeoutMs"> {
  /** Duración del cache en ms (default 12 h). */
  ttlMs?: number;
  /** Ignora el cache y vuelve a buscar. */
  force?: boolean;
}

const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_RATE = 0.5;
const KINDS = Object.keys(TAX_RULES) as InstrumentKind[];

let cache: { value: LoadedTaxRules; expiresAt: number } | null = null;
let inFlight: Promise<LoadedTaxRules> | null = null;

/** Para tests: vacía el cache. */
export function resetTaxRulesCache(): void {
  cache = null;
  inFlight = null;
}

function fixed(): LoadedTaxRules {
  return { rules: TAX_RULES, source: "fija", citations: [], asOf: now(), fromInternet: [] };
}

export async function loadTaxRules(opts: LoadTaxRulesOptions = {}): Promise<LoadedTaxRules> {
  const apiKey = opts.apiKey ?? process.env.ANTHROPIC_API_KEY;
  // Sin key no hay búsqueda ni cache: exactamente la tabla fija de siempre.
  if (!apiKey && !claudeCliEnabled()) return fixed();
  if (!opts.force && cache && cache.expiresAt > Date.now()) return cache.value;
  if (inFlight) return inFlight;
  inFlight = fetchRules({ ...opts, ...(apiKey ? { apiKey } : {}) })
    .then((value) => {
      // Si la búsqueda no sirvió, cacheamos igual (más corto) para no pegarle a la API en cada pedido.
      const ttl = value.source === "internet" ? (opts.ttlMs ?? DEFAULT_TTL_MS) : Math.min(opts.ttlMs ?? DEFAULT_TTL_MS, 10 * 60 * 1000);
      cache = { value, expiresAt: Date.now() + ttl };
      return value;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

const SYSTEM =
  "Sos un asistente que investiga normativa impositiva argentina. Buscá en fuentes oficiales (ARCA/AFIP, " +
  "InfoLeg, Boletín Oficial) y respondé SOLO con un objeto JSON válido, sin texto alrededor.";

function prompt(): string {
  const kinds = KINDS.map((k) => `- "${k}": ${TAX_RULES[k]!.assumption}`).join("\n");
  return (
    "Buscá la normativa vigente hoy en Argentina sobre el impuesto a las Ganancias (renta financiera) para " +
    "personas humanas residentes, para estos tipos de instrumento (la clave y la regla que tenemos hoy):\n" +
    `${kinds}\n\n` +
    "Devolvé SOLO un JSON con esta forma exacta, usando exactamente esas claves:\n" +
    '{ "rules": { "<clave>": { "rate": <alícuota sobre la ganancia en pesos, número entre 0 y 0.5; 0 si está exento>, ' +
    '"assumption": "<el supuesto en castellano llano, una oración en minúscula, sin punto final>", ' +
    '"basis": "<norma, por ejemplo: Ley 20.628 art. 26 inc. h>", "source": "<URL de la fuente>" } } }\n' +
    "Si no encontrás algo con certeza para una clave, omitila."
  );
}

interface RawRule {
  rate?: unknown;
  assumption?: unknown;
  basis?: unknown;
  source?: unknown;
}

async function fetchRules(opts: LoadTaxRulesOptions): Promise<LoadedTaxRules> {
  let answer;
  try {
    answer = await askWithWebSearch(prompt(), {
      apiKey: opts.apiKey,
      fetchImpl: opts.fetchImpl,
      model: opts.model,
      timeoutMs: opts.timeoutMs ?? 30_000,
      system: SYSTEM,
      maxUses: 4,
      maxTokens: 2000,
    });
  } catch {
    return fixed();
  }
  if (!answer) return fixed();
  const parsed = extractJson<{ rules?: Record<string, RawRule> }>(answer.text);
  const raw = parsed?.rules;
  if (!raw || typeof raw !== "object") return fixed();

  const asOf = now();
  const rules: TaxRules = { ...TAX_RULES };
  const fromInternet: InstrumentKind[] = [];
  for (const kind of KINDS) {
    const rule = validRule(raw[kind], answer.citations, asOf);
    if (rule) {
      rules[kind] = rule;
      fromInternet.push(kind);
    }
  }
  if (fromInternet.length === 0) return fixed();
  return { rules, source: "internet", citations: answer.citations, asOf, fromInternet };
}

function validRule(raw: RawRule | undefined, citations: WebCitation[], fetchedAt: string): TaxRule | null {
  if (!raw || typeof raw !== "object") return null;
  const { rate, assumption, basis, source } = raw;
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0 || rate > MAX_RATE) return null;
  if (typeof assumption !== "string" || assumption.trim().length < 10 || assumption.length > 400) return null;
  const sourceUrl = typeof source === "string" && /^https?:\/\//.test(source) ? source : citations[0]?.url;
  return {
    rate,
    assumption: assumption.trim().replace(/\.$/, ""),
    ...(typeof basis === "string" && basis.trim() ? { basis: basis.trim().slice(0, 200) } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
    fetchedAt,
  };
}
