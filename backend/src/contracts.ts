// COPIA EXACTA de frontend/src/lib/contracts.ts (fuente de verdad: el frontend).
// No edites este archivo a mano: cambiá primero el del frontend y volvé a copiarlo.
// `npm run check:contracts` verifica que coincidan. Todo lo que sigue a esta línea es la copia.
// ---- copia ----
/**
 * Contratos compartidos entre el frontend y el backend.
 *
 * PROVISORIO: espejo de lo que definen #22 (Option contract), #23 (Trace contract)
 * y #25 (API contract). Cuando esos issues se mergeen, este archivo se
 * alinea con ellos. Cualquier cambio acá avisalo en el canal del equipo.
 */

export type Currency = "ARS" | "USD";

export interface Money {
  currency: Currency;
  amount: number;
}

export type Profile = "conservador" | "moderado" | "agresivo";

export const PROFILES: Profile[] = ["conservador", "moderado", "agresivo"];

export type InstrumentKind =
  | "caucion"
  | "lecap"
  | "bono_usd"
  | "bono_ars"
  | "mep"
  | "accion"
  | "cedear"
  | "opcion"
  | "fci";

export type RiskLevel = "bajo" | "medio" | "alto";

/** Lo que haría falta mandarle a IOL para ejecutar una opción. */
export type OrderIntent =
  | {
      type: "order";
      symbol: string;
      market: "BCBA" | "NYSE" | "NASDAQ";
      side: "buy" | "sell";
      amount?: number;
      /** Moneda de `amount`; sin dato, pesos. Bonos en dólares (AL30D) se compran en USD. */
      currency?: Currency;
      quantity?: number;
      settlementTerm: "t0" | "t1";
    }
  | {
      type: "caucion";
      currency: Currency;
      amount: number;
      termDays: number;
    };

/** Una opción del Recomendador (#22). */
export interface Option {
  id: string;
  kind: InstrumentKind;
  /** Ticker o nombre corto: "S29E7", "AL30 → AL30D", "Caución 1 día". */
  instrument: string;
  title: string;
  amount: Money;
  termDays: number;
  /** Lo que tenés al final del plazo, neto de comisiones y antes de impuestos. */
  finalAmount: Money;
  /**
   * Ganancia neta. En opciones que quedan en otra moneda (dólar MEP) viene en esa
   * moneda y es lo que tenés al final: la ganancia en pesos depende del dólar futuro.
   */
  netResult: Money;
  /** Tasa nominal anual, decimal (0.26 = 26%). */
  tna?: number;
  fees: Money;
  riskLevel: RiskLevel;
  risks: string[];
  /** Explicación en castellano llano. */
  explanation: string;
  /** Dólar MEP a partir del cual pasarse a dólares hubiera convenido más. */
  breakevenMep?: number;
  order: OrderIntent;
  traceId: string;
}

// ---------- Recomendador ----------

export interface RecommendRequest {
  /** Lo que escribe el usuario: "Tengo $1.000.000 para 30 días". */
  text: string;
  profile: Profile;
  /** Traza de donde viene el pedido (por ejemplo, el stress test que lo motivó). La nueva traza la enlaza (#87). */
  fromTraceId?: string;
  /**
   * Contexto de riesgo que manda el Stress test (#82, #84): el análogo histórico
   * elegido y el shock por tipo de instrumento en ese análogo, decimal (-0.47 = -47%).
   * Con `noPrecedent` en `true` el Recomendador lo aclara pero no cambia el orden.
   */
  riskContext?: RiskContext;
}

export interface RiskContext {
  analogId: string;
  analogName: string;
  noPrecedent: boolean;
  shocks: Partial<Record<InstrumentKind, number>>;
}

export interface RecommendResponse {
  intent: { amount: Money; termDays: number; goal?: string };
  options: Option[];
  /** Dólar MEP usado para comparar. */
  mep: number;
  asOf: string;
  traceId: string;
  /** Ids de `options` que le sirven a cada perfil, en orden de ranking. Opcional: el frontend puede usarlo para agrupar. */
  groups?: Record<Profile, string[]>;
}

// ---------- Stress test ----------

export interface CrisisAnalog {
  id: string;
  name: string;
  /** Fecha del evento, YYYY-MM-DD. */
  date: string;
  /** Por qué la IA eligió esta crisis. */
  reason: string;
}

export interface PositionImpact {
  label: string;
  symbol?: string;
  assetClass: string;
  /** Movimiento en el análogo, decimal (-0.47 = -47%). */
  shockPct: number;
  /** Impacto en pesos de la posición si se repite. */
  impact: Money;
  /** true si se usó un activo equivalente porque este no existía en la crisis. */
  proxy?: boolean;
  /** true si no se pudo medir: ni IOL ni internet dieron su clase o precios en la crisis. Shock e impacto van en 0. */
  noData?: boolean;
  /** Id de la opción del Recomendador, cuando se estresan opciones (`optionIds`). Clave de fila en la tabla. */
  optionId?: string;
}

/** Cómo le fue al mercado argentino en esa situación: no todas son catástrofes. */
export type ScenarioTone = "negativa" | "positiva" | "mixta";

/** Una situación histórica parecida al titular, medida con precios de IOL sobre los mismos activos. */
export interface StressScenario {
  analog: CrisisAnalog & {
    /** Qué pasó, una frase. */
    summary: string;
    /** Ventana medida, YYYY-MM-DD inclusive. */
    window: { from: string; to: string };
    tone: ScenarioTone;
  };
  /** Mismas filas y mismo orden en todas las situaciones (cartera u opciones). */
  impacts: PositionImpact[];
  total: { pct: number; amount: Money };
}

export interface StressScope {
  /**
   * "todo": cartera u opciones completas; "parcial": solo las filas que tocan el titular;
   * "mencionada": el usuario dijo qué tiene ("tengo todo en Nvidia y TSMC") y se estresa esa cartera
   * hipotética (CEDEARs/acciones de BYMA) en vez de la real.
   */
  kind: "todo" | "parcial" | "mencionada";
  /** Clases de activo incluidas (las de `PositionImpact.assetClass`). Vacío con "todo". */
  assetClasses: string[];
  /** Símbolos puntuales nombrados en el titular, si hay. */
  symbols: string[];
  /** Por qué se eligió ese alcance, una frase. */
  reason: string;
  /** Cuántas filas quedaron afuera del estrés. */
  excluded: number;
  /** Con "mencionada": los activos que nombró el usuario, ya traducidos a tickers de BYMA. */
  mentioned?: Array<{ label: string; symbol: string; assetClass: string }>;
}

/** Rango de una fila (o del total) entre las situaciones, decimal (-0.1 = -10%). */
export interface ScenarioRange {
  min: number;
  avg: number;
  max: number;
}

/** Qué veríamos hoy según lo que pasó en las situaciones. */
export interface StressOutlook {
  /** Veredicto en castellano rioplatense, 1 o 2 frases cortas (máx. ~220 caracteres), con los números medidos. */
  summary: string;
  /** "ia" si la escribió Claude con los números medidos; "calculo" si es el texto armado sin IA. */
  source: "ia" | "calculo";
  /** Una por fila de `impacts`, en el mismo orden; `label`/`symbol`/`optionId` copian la fila. */
  rows: Array<{ label: string; symbol?: string; optionId?: string; range: ScenarioRange }>;
  total: ScenarioRange;
}

export interface StressRequest {
  headline: string;
  profile: Profile;
  /** Si viene, estresa estas opciones del Recomendador en vez de la cartera. */
  optionIds?: string[];
}

export interface StressResponse {
  headline: string;
  analog: CrisisAnalog | null;
  /** true si no hay un antecedente histórico: sin IA configurada o la búsqueda no encontró nada. No hay impactos. */
  noPrecedent: boolean;
  /** Por qué no hay antecedente (p. ej. "no hay IA configurada: definí ANTHROPIC_API_KEY"). Solo con `noPrecedent`. */
  noPrecedentReason?: string;
  impacts: PositionImpact[];
  total: { pct: number; amount: Money };
  /** Valor de la cartera (o de las opciones estresadas) hoy, en pesos. */
  portfolioValue?: Money;
  /**
   * Hasta 3 situaciones históricas parecidas (buenas, malas o mixtas), cada una medida sobre los
   * mismos activos. `analog`/`impacts`/`total` repiten la primera (la más parecida) por compatibilidad.
   */
  scenarios?: StressScenario[];
  /** Qué veríamos hoy según esas situaciones. Solo si hay al menos una. */
  outlook?: StressOutlook;
  /**
   * Qué parte de la cartera (u opciones) se estresó. Si el titular habla de algo puntual (deuda →
   * bonos, "el dólar" → activos en dólares, una acción por nombre) se estresa solo eso.
   */
  scope?: StressScope;
  traceId: string;
}

// ---------- Ejecución ----------

export interface ExecuteValidateRequest {
  option: Option;
  profile: Profile;
  /** Token de la DDJJ aceptada, si hizo falta (ver #64). */
  ddjjAcceptToken?: string;
}

export interface ExecutionCost {
  amount: Money;
  fees: Money;
  taxes?: Money;
  total: Money;
}

export type ExecuteValidateResponse =
  | { status: "ok"; validationId: string; cost: ExecutionCost; risks: string[]; traceId: string }
  | { status: "confirmation_url"; confirmationUrl: string; cost: ExecutionCost; risks: string[]; traceId: string }
  /** `url`: link de IOL con el texto completo de la DDJJ, si lo da `get_ddjj`. */
  | { status: "requires_ddjj"; ddjj: { requestToken: string; title: string; text: string; url?: string }; traceId: string }
  | { status: "blocked"; reason: string; traceId: string };

export interface ExecuteConfirmRequest {
  validationId: string;
  traceId: string;
}

export type OrderState = "pending" | "partially_filled" | "filled" | "cancelled" | "rejected";

export interface OrderStatus {
  orderId: string;
  state: OrderState;
  detail?: string;
  updatedAt: string;
}

export interface ExecuteConfirmResponse {
  orderId: string;
  status: OrderStatus;
  traceId: string;
}

export interface AcceptDdjjRequest {
  requestToken: string;
  traceId: string;
  /** `true` solo si el usuario leyó la DDJJ y tocó «Acepto». Sin esto el backend no llama a `accept_ddjj`. */
  accepted: true;
}

export interface AcceptDdjjResponse {
  ddjjAcceptToken: string;
}

// ---------- Traza (#23) ----------

export type TraceStepKind =
  | "trigger"
  | "data"
  | "reasoning"
  | "alternatives"
  | "decision"
  | "validation"
  | "confirmation"
  | "outcome";

export interface TraceStep {
  step: TraceStepKind;
  at: string;
  summary: string;
  detail?: unknown;
}

export interface Trace {
  id: string;
  kind: "recommend" | "stress" | "execute" | "rule" | "module";
  createdAt: string;
  /** Ids de trazas relacionadas (por ejemplo, la recomendación que originó una ejecución). */
  links: string[];
  steps: TraceStep[];
}

// ---------- Reglas permanentes (#93) ----------

/**
 * Una regla del usuario se activó. El backend abre una traza (disparador = la regla)
 * y la propuesta sigue por el flujo de ejecución de siempre, enlazada a esa traza.
 */
export interface RuleFireRequest {
  rule: { id: string; name: string; description: string };
  profile: Profile;
  /** Saldo con el que se evaluó la regla. */
  balance: Balance;
  /** Por qué se activó, paso a paso, en castellano llano. */
  steps: string[];
  /** Lo que propone la regla, todavía sin validar. */
  proposal: Omit<Option, "traceId">;
}

export interface RuleFireResponse {
  traceId: string;
}

// ---------- Cuenta ----------

export interface Balance {
  ars: number;
  usd: number;
  asOf: string;
}

// ---------- Reglas guardadas (`GET /rules`, `PUT /rules`) ----------

export type RuleTemplate = "caucion_ociosa" | "excedente_mep";

/** Una regla permanente del usuario. `PUT /rules` recibe la lista completa y la reemplaza. */
export interface StandingRule {
  id: string;
  template: RuleTemplate;
  /** Pesos que la regla deja siempre disponibles en la cuenta. */
  keepArs: number;
  enabled: boolean;
  createdAt: string;
}
