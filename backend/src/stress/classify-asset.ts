import { askWithWebSearch, extractJson, type WebCitation, type WebSearchOptions } from "../ai/web-search.js";
import type { McpClient } from "../mcp/types.js";
import { ASSET_CLASSES, type AssetClass } from "./proxies.js";

/**
 * Clase de activo buscada, sin listas fijas de tickers ni de sectores.
 * Orden: (1) IOL: `get_asset_info` (tipo, moneda, sector y símbolos relacionados) o, si no
 * responde, el `type` de `get_portfolio`; (2) búsqueda web con Claude. Si ninguno alcanza,
 * `null`: el Stress test marca ese activo "sin datos" en vez de adivinar.
 * Nunca tira: si IOL o la API fallan, sigue al paso siguiente.
 */
export type AssetClassSource = "iol" | "internet";

export interface AssetClassResolution {
  assetClass: AssetClass;
  source: AssetClassSource;
  /** Sector del emisor tal como lo dio IOL o internet (texto libre). */
  sector?: string;
  /** Por qué: el tipo/sector de IOL o la razón del modelo. */
  detail?: string;
  citations?: WebCitation[];
}

export interface ResolveOptions extends WebSearchOptions {
  /** Desactiva la búsqueda web (paso 2). */
  noWeb?: boolean;
  /** Las llamadas a IOL van acá (traza). */
  log?: Array<{ tool: string; args: Record<string, unknown> }>;
}

const cache = new Map<string, AssetClassResolution>();

/** Solo para tests. */
export function clearAssetClassCache() {
  cache.clear();
}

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

/**
 * Clase según lo que dice IOL (`get_asset_info`, o solo el `type` del portfolio), o null si no
 * alcanza (p. ej. un bono sin moneda ni especie `D` relacionada). Lee los campos de IOL; no
 * conoce tickers ni sectores.
 */
export function classFromIolInfo(
  symbol: string,
  info: unknown,
  iolType = "",
): { assetClass: AssetClass; detail: string; sector?: string } | null {
  const i = (info && typeof info === "object" ? info : {}) as Record<string, unknown>;
  const type = pick(i, ["type", "asset_type", "instrument_type", "tipo", "instrumento"]) || iolType;
  const sector = pick(i, ["sector", "industry", "industria", "subsector"]).trim();
  const currency = pick(i, ["currency", "moneda"]);
  const related = JSON.stringify(i.related_symbols ?? i.related ?? i.pairs ?? "");
  const T = type.toUpperCase();
  const detail = [type && `tipo ${type}`, sector && `sector ${sector}`, currency && `moneda ${currency}`].filter(Boolean).join(", ");
  const withSector = sector ? { sector } : {};

  if (T.includes("CEDEAR")) return { assetClass: "cedear", detail, ...withSector };
  if (/FONDO|LETRA|LECAP|CAUCI/.test(T)) return { assetClass: "pesos", detail };
  if (/BONO|T[IÍ]TULO|TIT\.|OBLIGAC|PUBLIC/.test(T)) {
    // Bono en dólares: moneda dólar o IOL lista su especie `D`/`C` (MEP/cable).
    const usd = /D[OÓ]LAR|USD|U\$S/i.test(currency) || new RegExp(`"${symbol.toUpperCase()}[DC]"`).test(related.toUpperCase());
    if (usd) return { assetClass: "bono_usd", detail };
    return null; // en pesos o sin datos de moneda: no alcanza para saber cómo se mueve.
  }
  if (/ACCI/.test(T)) return { assetClass: "accion", detail, ...withSector };
  return null;
}

async function fromIol(mcp: McpClient, symbol: string, iolType: string, opts: ResolveOptions) {
  const args = { symbol, market: "BCBA" };
  let info: unknown = null;
  try {
    info = await mcp.callTool("get_asset_info", args);
    opts.log?.push({ tool: "get_asset_info", args });
  } catch {
    // IOL no lo informó o falló: queda el `type` del portfolio, que también es de IOL.
  }
  return classFromIolInfo(symbol, info, iolType);
}

async function fromWeb(symbol: string, iolType: string, opts: ResolveOptions): Promise<AssetClassResolution | null> {
  if (opts.noWeb) return null;
  const prompt =
    `Ticker argentino ${symbol} en BYMA/BCBA (tipo en el broker: "${iolType || "desconocido"}"). ` +
    `Buscá en internet qué instrumento es y clasificalo en UNA de estas clases: ` +
    `"accion" (acción argentina), "bono_usd" (bono que paga en dólares), "cedear", "pesos" (letra, bono o instrumento a tasa en pesos). ` +
    `Si es una acción, decí también el sector del emisor. Si no lo encontrás, respondé {"assetClass": null}. ` +
    `Respondé SOLO JSON: {"assetClass": "...", "sector": "..." | null, "reason": "una frase"}`;
  try {
    const ans = await askWithWebSearch(prompt, { ...opts, maxUses: opts.maxUses ?? 2, maxTokens: opts.maxTokens ?? 800 });
    if (!ans) return null;
    const json = extractJson<{ assetClass?: string; sector?: unknown; reason?: string }>(ans.text);
    const c = json?.assetClass as AssetClass | undefined;
    if (!c || !ASSET_CLASSES.includes(c)) return null;
    return {
      assetClass: c,
      source: "internet",
      ...(typeof json?.sector === "string" && json.sector.trim() ? { sector: json.sector.trim() } : {}),
      ...(json?.reason ? { detail: json.reason } : {}),
      citations: ans.citations,
    };
  } catch {
    return null;
  }
}

/** Clase de activo de `symbol`: IOL → internet → `null` ("sin datos"). Cacheada por símbolo. */
export async function resolveAssetClass(
  mcp: McpClient,
  symbol: string,
  iolType = "",
  opts: ResolveOptions = {},
): Promise<AssetClassResolution | null> {
  const key = symbol.toUpperCase();
  const hit = cache.get(key);
  if (hit) return hit;

  let res: AssetClassResolution | null = null;
  const iol = await fromIol(mcp, key, iolType, opts);
  if (iol) res = { source: "iol", ...iol };
  res ??= await fromWeb(key, iolType, opts);
  // Sin clase no se cachea: si mañana hay key o IOL responde, se vuelve a buscar.
  if (res) cache.set(key, res);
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
