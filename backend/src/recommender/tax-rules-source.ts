import type { InstrumentKind } from "../contracts.js";
import { askWithWebSearch, extractJson, type WebCitation, type WebSearchOptions } from "../ai/web-search.js";
import { claudeCliEnabled } from "../ai/claude-cli.js";
import { kv, persistInBackground } from "../storage/kv.js";
import { now } from "../util.js";
import { TAX_KINDS, type TaxRule, type TaxRules, type TaxRulesInput } from "./taxes.js";

/**
 * Reglas de impuestos del Recomendador buscadas en internet (normativa vigente de ARCA/AFIP y la
 * ley de Ganancias). No hay tabla fija de respaldo.
 *
 * - Cada regla que llega se valida (clave conocida, alícuota entre 0 y 0,5, supuesto, norma y
 *   fuente); la que no valida se descarta y ese tipo de instrumento queda sin estimar.
 * - La última búsqueda válida se guarda en el KV persistente (`tax-rules/latest`): sirve aunque el
 *   proceso se reinicie, aunque no haya IA o aunque una búsqueda nueva falle. Lleva su fecha.
 * - Sin IA (`ANTHROPIC_API_KEY` o `CLAUDE_CLI=1`) y sin reglas guardadas: `rules` vacío y
 *   `reason: "sin-ia"`. Si la búsqueda falla y no hay guardadas: `reason: "busqueda-fallo"`.
 * - Cache en memoria con TTL (12 h por defecto) y una única request en vuelo a la vez.
 */

export interface LoadedTaxRules extends TaxRulesInput {
  /** `internet`: hay reglas buscadas en internet (de ahora o guardadas); `ninguna`: no hay. */
  source: "internet" | "ninguna";
  citations: WebCitation[];
  /** Cuándo se hizo la búsqueda de la que salen las reglas (o ahora, si no hay). */
  asOf: string;
  /** Claves que vinieron de internet y pasaron la validación. */
  fromInternet: InstrumentKind[];
  /** Claves buscadas que no vinieron o no pasaron la validación: quedan sin estimar. */
  missing: InstrumentKind[];
  /** Si las reglas salen del KV (una búsqueda anterior) y no de una búsqueda de este proceso. */
  persisted?: boolean;
}

export interface LoadTaxRulesOptions extends Pick<WebSearchOptions, "apiKey" | "fetchImpl" | "model" | "timeoutMs"> {
  /** Duración del cache en ms (default 12 h). */
  ttlMs?: number;
  /** Ignora el cache y lo guardado, y vuelve a buscar. */
  force?: boolean;
}

const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
const MAX_RATE = 0.5;
const KINDS = Object.keys(TAX_KINDS) as InstrumentKind[];
const NS = "tax-rules";
const KEY = "latest";

let cache: { value: LoadedTaxRules; expiresAt: number } | null = null;
let inFlight: Promise<LoadedTaxRules> | null = null;

/** Para tests: vacía el cache en memoria (como si el proceso reiniciara; el KV queda). */
export function resetTaxRulesCache(): void {
  cache = null;
  inFlight = null;
}

function none(reason: LoadedTaxRules["reason"]): LoadedTaxRules {
  return { rules: {}, source: "ninguna", citations: [], asOf: now(), fromInternet: [], missing: [...KINDS], ...(reason ? { reason } : {}) };
}

async function readSaved(): Promise<LoadedTaxRules | undefined> {
  try {
    const saved = await kv().get<LoadedTaxRules>(NS, KEY);
    if (!saved || saved.source !== "internet" || !saved.rules || Object.keys(saved.rules).length === 0) return undefined;
    return { ...saved, persisted: true };
  } catch {
    return undefined;
  }
}

export async function loadTaxRules(opts: LoadTaxRulesOptions = {}): Promise<LoadedTaxRules> {
  const apiKey = opts.apiKey ?? process.env.ANTHROPIC_API_KEY;
  const hasAi = Boolean(apiKey) || claudeCliEnabled();
  if (!opts.force && cache && cache.expiresAt > Date.now()) return cache.value;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const saved = opts.force ? undefined : await readSaved();
    // Sin IA: la última búsqueda guardada, o nada (sin estimar). No se cachea "nada" para tomar
    // las reglas apenas otra instancia las guarde.
    if (!hasAi) {
      if (saved) cache = { value: saved, expiresAt: Date.now() + RETRY_MS };
      return saved ?? none("sin-ia");
    }
    const ttl = opts.ttlMs ?? DEFAULT_TTL_MS;
    const savedAge = saved ? Date.now() - Date.parse(saved.asOf) : Infinity;
    if (saved && savedAge < ttl) {
      cache = { value: saved, expiresAt: Date.now() + (ttl - savedAge) };
      return saved;
    }
    const fresh = await fetchRules({ ...opts, ...(apiKey ? { apiKey } : {}) });
    if (fresh) {
      persistInBackground(NS, KEY, fresh);
      cache = { value: fresh, expiresAt: Date.now() + ttl };
      return fresh;
    }
    // La búsqueda falló: la última guardada (aunque sea vieja) o sin estimar. Reintenta en 10 min.
    const value = saved ?? (await readSaved()) ?? none("busqueda-fallo");
    cache = { value, expiresAt: Date.now() + Math.min(ttl, RETRY_MS) };
    return value;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

const SYSTEM =
  "Sos un asistente que investiga normativa impositiva argentina. Buscá en fuentes oficiales (ARCA/AFIP, " +
  "InfoLeg, Boletín Oficial) y respondé SOLO con un objeto JSON válido, sin texto alrededor.";

function prompt(): string {
  const kinds = KINDS.map((k) => `- "${k}": ${TAX_KINDS[k]}`).join("\n");
  return (
    "Buscá la normativa vigente hoy en Argentina sobre el impuesto a las Ganancias (renta financiera) para " +
    "personas humanas residentes, para estos tipos de instrumento (la clave y qué es):\n" +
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

/** `null` si la búsqueda falló o no trajo ninguna regla válida. */
async function fetchRules(opts: LoadTaxRulesOptions): Promise<LoadedTaxRules | null> {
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
    return null;
  }
  if (!answer) return null;
  const parsed = extractJson<{ rules?: Record<string, RawRule> }>(answer.text);
  const raw = parsed?.rules;
  if (!raw || typeof raw !== "object") return null;

  const asOf = now();
  const rules: TaxRules = {};
  const fromInternet: InstrumentKind[] = [];
  const missing: InstrumentKind[] = [];
  for (const kind of KINDS) {
    const rule = validRule(raw[kind], answer.citations, asOf);
    if (rule) {
      rules[kind] = rule;
      fromInternet.push(kind);
    } else {
      missing.push(kind);
    }
  }
  if (fromInternet.length === 0) return null;
  return { rules, source: "internet", citations: answer.citations, asOf, fromInternet, missing };
}

function validRule(raw: RawRule | undefined, citations: WebCitation[], fetchedAt: string): TaxRule | null {
  if (!raw || typeof raw !== "object") return null;
  const { rate, assumption, basis, source } = raw;
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0 || rate > MAX_RATE) return null;
  if (typeof assumption !== "string" || assumption.trim().length < 10 || assumption.length > 400) return null;
  // Sin norma o sin fuente no la usamos: no estimamos con algo que no se puede verificar.
  if (typeof basis !== "string" || !basis.trim()) return null;
  const sourceUrl = typeof source === "string" && /^https?:\/\//.test(source) ? source : citations[0]?.url;
  if (!sourceUrl) return null;
  return {
    rate,
    assumption: assumption.trim().replace(/\.$/, ""),
    basis: basis.trim().slice(0, 200),
    sourceUrl,
    fetchedAt,
  };
}
