/**
 * Proxies por clase de activo (#75). Si un activo no cotizaba en la ventana de la crisis
 * (por ejemplo AL30, emitido en 2020), medimos el shock con un activo equivalente que sí
 * tiene historia en `get_price_history`. Las listas van en orden de preferencia: se usa el
 * primero que tenga al menos dos cierres en la ventana.
 *
 * Verificado en vivo para PASO 2019 (2019-08-09 a 2019-08-30): GGAL, BMA, YPFD, PAMP, AY24 y
 * AY24D tienen barras; AL30 y S29E7 devuelven `{"bars":[]}`.
 */
export type AssetClass = "banco" | "energia" | "accion" | "bono_usd" | "cedear" | "pesos";

export const PROXIES: Record<AssetClass, string[]> = {
  banco: ["GGAL", "BMA"],
  energia: ["YPFD", "PAMP"],
  accion: ["GGAL", "YPFD"],
  /** Bonos en dólares medidos en pesos: AY24 (bono soberano hasta 2024) cubre 2015–2023. */
  bono_usd: ["AY24", "AL30", "GD30"],
  cedear: ["SPY", "AAPL"],
  /**
   * Pesos (caución, LECAP, FCI money market): IOL no tiene historia de tasas de caución
   * (`get_caucion_rates` solo da la de hoy) y las LECAP de cada crisis ya vencieron. En pesos
   * nominales el capital no cae: el shock es 0% y la pérdida real se ve en el dólar implícito.
   */
  pesos: [],
};

/** Pares (pesos, dólares) del mismo bono: su cociente es el dólar implícito (MEP). */
export const DOLLAR_PAIRS: Array<[string, string]> = [
  ["AL30", "AL30D"],
  ["AY24", "AY24D"],
  ["GD30", "GD30D"],
];

const BANKS = new Set(["GGAL", "BMA", "SUPV", "BBAR", "VALO", "BPAT", "BHIP"]);
const ENERGY = new Set(["YPFD", "PAMP", "TGSU2", "TGNO4", "CEPU", "EDN", "TRAN", "CRES", "VIST"]);

/** Clase de activo a partir del ticker y el `type` de IOL (`get_portfolio`). */
export function assetClassOf(symbol: string, iolType = ""): AssetClass {
  const s = symbol.toUpperCase();
  const t = iolType.toUpperCase();
  if (t.includes("CEDEAR")) return "cedear";
  if (t.includes("ACCION")) return BANKS.has(s) ? "banco" : ENERGY.has(s) ? "energia" : "accion";
  if (t.includes("LETRA") || t.includes("FONDO") || /^[ST]\d{2}[A-Z]\d$/.test(s)) return "pesos";
  return "bono_usd";
}

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  banco: "Acciones bancarias",
  energia: "Acciones de energía",
  accion: "Acciones",
  bono_usd: "Bonos en dólares",
  cedear: "CEDEARs",
  pesos: "Pesos (tasa fija)",
};
