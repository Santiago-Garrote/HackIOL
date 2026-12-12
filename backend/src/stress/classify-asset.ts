import { askWithWebSearch, extractJson, type WebCitation, type WebSearchOptions } from "../ai/web-search.js";
import type { McpClient } from "../mcp/types.js";
import { assetClassOf, type AssetClass } from "./proxies.js";

/**
 * Clase de activo buscada en vez de sacada de listas fijas de tickers.
 * Orden: (1) `get_asset_info` del MCP de IOL (tipo, moneda, sector si lo trae), (2) búsqueda
 * web con Claude (sector del emisor en BYMA), (3) la tabla fija de `assetClassOf`.
 * Nunca tira: si IOL o la API fallan, sigue al paso siguiente.
 */
export type AssetClassSource = "iol" | "internet" | "fija";

export interface AssetClassResolution {
  assetClass: AssetClass;
  source: AssetClassSource;
  /** Por qué: el tipo/sector de IOL, la razón del modelo o "lista fija". */
  detail?: string;
  citations?: WebCitation[];
}

export interface ResolveOptions extends WebSearchOptions {
  /** Desactiva la búsqueda web (paso 2). */
  noWeb?: boolean;
  /** Las llamadas a IOL van acá (traza). */
  log?: Array<{ tool: string; args: Record<string, unknown> }>;
}

const CLASSES: AssetClass[] = ["banco", "energia", "accion", "bono_usd", "cedear", "pesos"];
const cache = new Map<string, AssetClassResolution>();

/** Solo para tests. */
export function clearAssetClassCache() {
  cache.clear();
}

const BANK_RE = /banc|bank|financ/i;
const ENERGY_RE = /energ|petr[oó]l|oil|gas|el[eé]ctric|electric|utilit|hidrocarb|combustib/i;

/** Texto de los campos de `get_asset_info` que nos interesan, tolerante a la forma exacta. */
function pick(info: Record<string, unknown>, keys: string[]): string {
  const out: string[] = [];
  for (const k of keys) {
    const v = info[k];
    if (typeof v === "string") out.push(v);
    else if (v && typeof v === "object" && typeof (v as { name?: unknown }).name === "string") out.push((v as { name: string }).name);
  }
  return out.join(" ");
}

/** Clase según `get_asset_info`, o null si no alcanza para decidir (p. ej. acción sin sector). */
export function classFromIolInfo(symbol: string, info: unknown, iolType = ""): { assetClass: AssetClass; detail: string } | null {
  if (!info || typeof info !== "object") return null;
  const i = info as Record<string, unknown>;
  const type = pick(i, ["type", "asset_type", "instrument_type", "tipo", "instrumento"]) || iolType;
  const sector = pick(i, ["sector", "industry", "industria", "subsector", "panel"]);
  const currency = pick(i, ["currency", "moneda"]);
  const related = JSON.stringify(i.related_symbols ?? i.related ?? i.pairs ?? "");
  const T = type.toUpperCase();
  const detail = [type && `tipo ${type}`, sector && `sector ${sector}`, currency && `moneda ${currency}`].filter(Boolean).join(", ");

  if (T.includes("CEDEAR")) return { assetClass: "cedear", detail };
  if (/FONDO|LETRA|LECAP|CAUCI/.test(T)) return { assetClass: "pesos", detail };
  if (/BONO|T[IÍ]TULO|TIT\.|OBLIGAC|PUBLIC/.test(T)) {
    const usd = /D[OÓ]LAR|USD|U\$S/i.test(currency) || new RegExp(`"${symbol.toUpperCase()}[DC]"`).test(related.toUpperCase());
    if (usd) return { assetClass: "bono_usd", detail };
    if (/PESO|ARS/i.test(currency)) return { assetClass: "pesos", detail };
    return null;
  }
  if (/ACCI/.test(T)) {
    if (!sector) return null; // IOL no dice el sector: lo buscamos en internet.
    if (BANK_RE.test(sector)) return { assetClass: "banco", detail };
    if (ENERGY_RE.test(sector)) return { assetClass: "energia", detail };
    return { assetClass: "accion", detail };
  }
  return null;
}

async function fromIol(mcp: McpClient, symbol: string, iolType: string, opts: ResolveOptions) {
  const args = { symbol, market: "BCBA" };
  try {
    const info = await mcp.callTool("get_asset_info", args);
    opts.log?.push({ tool: "get_asset_info", args });
    return classFromIolInfo(symbol, info, iolType);
  } catch {
    return null; // sin fixture o IOL caído: seguimos.
  }
}

async function fromWeb(symbol: string, iolType: string, opts: ResolveOptions): Promise<AssetClassResolution | null> {
  if (opts.noWeb) return null;
  const prompt =
    `Ticker argentino ${symbol} en BYMA/BCBA (tipo en el broker: "${iolType || "desconocido"}"). ` +
    `Buscá en internet a qué sector pertenece el emisor y clasificalo en UNA de estas clases: ` +
    `"banco" (bancos y financieras), "energia" (petróleo, gas, electricidad), "accion" (otra acción argentina), ` +
    `"bono_usd" (bono en dólares), "cedear", "pesos" (letra o instrumento a tasa en pesos). ` +
    `Respondé SOLO JSON: {"assetClass": "...", "reason": "una frase"}`;
  try {
    const ans = await askWithWebSearch(prompt, { ...opts, maxUses: opts.maxUses ?? 2, maxTokens: opts.maxTokens ?? 800 });
    if (!ans) return null;
    const json = extractJson<{ assetClass?: string; reason?: string }>(ans.text);
    const c = json?.assetClass as AssetClass | undefined;
    if (!c || !CLASSES.includes(c)) return null;
    return {
      assetClass: c,
      source: "internet",
      ...(json?.reason ? { detail: json.reason } : {}),
      citations: ans.citations,
    };
  } catch {
    return null;
  }
}

/** Clase de activo de `symbol`: IOL → internet → tabla fija. Cacheada por símbolo. */
export async function resolveAssetClass(
  mcp: McpClient,
  symbol: string,
  iolType = "",
  opts: ResolveOptions = {},
): Promise<AssetClassResolution> {
  const key = symbol.toUpperCase();
  const hit = cache.get(key);
  if (hit) return hit;

  let res: AssetClassResolution | null = null;
  const iol = await fromIol(mcp, key, iolType, opts);
  if (iol) res = { assetClass: iol.assetClass, source: "iol", detail: iol.detail };
  res ??= await fromWeb(key, iolType, opts);
  res ??= { assetClass: assetClassOf(key, iolType), source: "fija", detail: "lista fija de tickers" };

  // La lista fija no se cachea: si mañana hay key o IOL responde, se vuelve a buscar.
  if (res.source !== "fija") cache.set(key, res);
  return res;
}

/**
 * Proxy buscado en internet (#75 dinámico): un ticker de BYMA comparable a `symbol` que cotizara
 * entre `from` y `to`. Devuelve candidatos; quien llama los prueba con `get_price_history`.
 */
export async function suggestProxiesOnline(
  symbol: string,
  assetClass: AssetClass,
  window: { from: string; to: string },
  opts: WebSearchOptions = {},
): Promise<{ symbols: string[]; citations: WebCitation[] } | null> {
  const prompt =
    `El activo argentino ${symbol} (clase "${assetClass}") no cotizaba entre ${window.from} y ${window.to}. ` +
    `Buscá hasta 3 tickers de BYMA/BCBA comparables (mismo sector o tipo de instrumento) que sí cotizaran en esas fechas. ` +
    `Respondé SOLO JSON: {"symbols": ["TICKER", ...], "reason": "una frase"}`;
  try {
    const ans = await askWithWebSearch(prompt, { ...opts, maxUses: opts.maxUses ?? 2, maxTokens: opts.maxTokens ?? 600 });
    if (!ans) return null;
    const json = extractJson<{ symbols?: unknown }>(ans.text);
    const symbols = Array.isArray(json?.symbols)
      ? json.symbols.filter((s): s is string => typeof s === "string" && /^[A-Z0-9]{2,8}$/.test(s.toUpperCase())).map((s) => s.toUpperCase()).slice(0, 3)
      : [];
    return symbols.length ? { symbols, citations: ans.citations } : null;
  } catch {
    return null;
  }
}
