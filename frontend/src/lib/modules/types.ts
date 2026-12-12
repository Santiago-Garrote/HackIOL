/**
 * Contratos de los módulos opcionales del Auto inversor (#94): guardián SL/TP,
 * calendario de cobros y seguro con opciones. Viven acá y no en `contracts.ts`
 * para no pisarse con otras historias; si el backend los adopta, se mudan.
 */
import type { Profile } from "@/lib/contracts";
import type { AlternativeItem } from "@/lib/traceDetail";

/** Una tenencia de la cartera, como la devuelve `get_portfolio` (simplificada). */
export interface Position {
  symbol: string;
  description: string;
  /** "accion", "bono", "letra": para saber qué cobros esperar. */
  assetType: "accion" | "bono" | "letra";
  quantity: number;
  /** Precio por unidad hoy, en pesos (`unit_price` de get_portfolio: valuación = cantidad × precio). */
  price: number;
  /** Precio promedio de compra por unidad, en pesos. */
  averageEntryPrice: number;
}

export interface Portfolio {
  positions: Position[];
  asOf: string;
}

/** Un cobro que viene: cupón, amortización, vencimiento o dividendo. */
export interface CorporateEvent {
  symbol: string;
  type: "cupon" | "amortizacion" | "vencimiento" | "dividendo";
  /** YYYY-MM-DD. */
  paymentDate: string;
  /** Cuánto paga cada unidad, en pesos. Sin valor si todavía no se anunció. */
  amountPerUnit?: number;
  /** De dónde sale el dato: "IOL" (get_next_corporate_events) o "prospecto". */
  source: string;
}

/** Un put de la cadena de opciones (`get_options_chain`). */
export interface PutQuote {
  symbol: string;
  underlying: string;
  strike: number;
  /** YYYY-MM-DD. */
  expiration: string;
  ask: number | null;
  delta: number | null;
}

/** Qué módulo registra la decisión. */
export type ModuleName = "guardian" | "cobros" | "seguro";

/**
 * Lo que un módulo manda a registrar como traza: el disparador y los pasos que lo
 * llevaron a proponer algo. La ejecución (si la hay) va por el flujo de siempre y
 * su traza enlaza a esta.
 */
export interface ModuleTraceRequest {
  module: ModuleName;
  profile: Profile;
  trigger: string;
  data: { summary: string; tools: string[] };
  reasoning: string[];
  alternatives?: AlternativeItem[];
  decision: { summary: string; why: string };
}

/** Último precio de un activo (`GET /quotes`, de `get_asset_quote` BCBA t1). */
export interface Quote {
  symbol: string;
  /** Precio por unidad, en pesos. */
  price: number;
  /** Variación del día en %, como la informa IOL (0.83 = +0,83 %). */
  variationPct: number | null;
  /** Hora de la última operación (ISO), si IOL la informa. */
  time: string | null;
}

export interface QuotesResponse {
  quotes: Quote[];
  /** Símbolos pedidos que IOL no cotizó. */
  missing: string[];
  asOf: string;
}

/** Un SL/TP o alarma que ya está armado en la cuenta de IOL (`get_stop_loss_and_take_profit`). */
export interface IolGuard {
  id: string;
  symbol: string;
  type: "stop_loss" | "take_profit" | "alarm";
  /** "price": `triggerPrice` es el precio; "percent": es un % desde `referencePrice`. */
  condition: "price" | "percent";
  triggerPrice: number | null;
  referencePrice: number | null;
  quantity: number | null;
  enabled: boolean;
}
