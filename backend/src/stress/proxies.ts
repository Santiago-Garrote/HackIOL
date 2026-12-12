/**
 * Clases de activo del Stress test. La clase de cada activo sale de IOL (`get_asset_info` o el
 * `type` de `get_portfolio`) o de una búsqueda en internet (`classify-asset.ts`); no hay listas
 * fijas de tickers. El sector del emisor, si se conoce, viaja aparte como texto libre.
 */
export type AssetClass = "accion" | "bono_usd" | "cedear" | "pesos";

export const ASSET_CLASSES: readonly AssetClass[] = ["accion", "bono_usd", "cedear", "pesos"];

/**
 * Pares (pesos, dólares) del mismo bono: su cociente es el dólar implícito (MEP). No es un
 * "caso" sino cómo se define el dólar MEP en BYMA: se compra el bono en pesos y se vende su
 * especie `D`. AL30/GD30 son los bonos de referencia de hoy; AY24 cubre ventanas previas a 2020,
 * cuando AL30 no existía. Se usa el primer par que tenga precios en la ventana.
 */
export const DOLLAR_PAIRS: Array<[string, string]> = [
  ["AL30", "AL30D"],
  ["AY24", "AY24D"],
  ["GD30", "GD30D"],
];

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  accion: "Acciones",
  bono_usd: "Bonos en dólares",
  cedear: "CEDEARs",
  pesos: "Pesos (tasa fija)",
};

/** Etiqueta de la clase, con el sector si IOL o internet lo dieron: "Acciones (Bancos)". */
export function assetClassLabel(c: AssetClass, sector?: string): string {
  return sector ? `${ASSET_CLASS_LABEL[c]} (${sector})` : ASSET_CLASS_LABEL[c];
}
