import type { Balance, Option, RuleTemplate, StandingRule } from "./contracts";

export type { RuleTemplate, StandingRule };

/**
 * Reglas permanentes (#93).
 *
 * El usuario arma una regla a partir de una plantilla ("mantené el efectivo ocioso en
 * caución, dejando $X disponible"). `evaluateRule` es una función pura: mira el saldo
 * y, si la regla se activa, propone una operación. La propuesta nunca se ejecuta sola:
 * pasa por el mismo flujo validar → confirmar (→ DDJJ) que el resto de la app, que
 * también chequea la política de perfil antes de cualquier `validate_*`.
 *
 * Sin imports en tiempo de ejecución, para que `node --test` lo cargue directo.
 */

export interface RuleTemplateInfo {
  template: RuleTemplate;
  title: string;
  /** Qué hace, en una línea, con el monto ya puesto. */
  describe: (keepArs: number) => string;
  /** Valor sugerido al crear la regla. */
  defaultKeepArs: number;
}

/** Monto mínimo que acepta IOL para una caución. */
export const CAUCION_MIN_ARS = 100_000;
/** Por debajo de esto no vale la pena pasar a MEP (comisiones y DDJJ). */
export const MEP_MIN_ARS = 100_000;

/**
 * Datos de IOL con los que la regla estima el resultado. Salen de `GET /reference`; cada uno es
 * `null` si IOL no lo dio, y entonces la regla no inventa un número.
 */
export interface ReferenceRates {
  /** TNA de la caución colocadora a 1 día, como fracción (0,2 = 20%). */
  caucionTna: number | null;
  /** Dólar MEP implícito (AL30 / AL30D). */
  mep: number | null;
  /**
   * Comisión por orden (fracción del monto) que IOL cobró en las últimas órdenes ejecutadas de la
   * cuenta. `null` si no hay órdenes para medirla: la comisión real la informa IOL al validar.
   */
  orderFeeRate: number | null;
}

/** Sin datos de IOL: la regla dice que no puede estimar en vez de inventar. */
export const NO_REFERENCE: ReferenceRates = { caucionTna: null, mep: null, orderFeeRate: null };

/** Cómo se cuenta la comisión cuando no la medimos. */
export const FEE_AT_VALIDATION = "la comisión exacta la informa IOL al validar, antes de confirmar.";

const ars = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const fmt = (n: number) => ars.format(n);

export const RULE_TEMPLATES: Record<RuleTemplate, RuleTemplateInfo> = {
  caucion_ociosa: {
    template: "caucion_ociosa",
    title: "Mantener el efectivo ocioso en caución",
    describe: (keep) => `Si tenés más de ${fmt(keep)} en pesos sin usar, colocar el resto en caución a 1 día.`,
    defaultKeepArs: 2_000_000,
  },
  excedente_mep: {
    template: "excedente_mep",
    title: "Pasar el excedente de pesos a dólar MEP",
    describe: (keep) => `Si tus pesos superan ${fmt(keep)}, pasar el excedente a dólar MEP.`,
    defaultKeepArs: 5_000_000,
  },
};

/** Lo que la regla propone hacer, sin el id de traza (lo pone quien registra la activación). */
export type RuleProposal = Omit<Option, "traceId">;

export type RuleEvaluation =
  | { fired: false; ruleId: string; reason: string; steps: string[] }
  | {
      fired: true;
      ruleId: string;
      reason: string;
      steps: string[];
      proposal: RuleProposal;
    };

function caucionProposal(amount: number, tna: number): RuleProposal {
  // La comisión de la caución no se puede medir de antemano (no hay tool que la dé): el resultado
  // va bruto y IOL informa el costo al validar.
  const final = amount * (1 + tna / 365);
  return {
    id: "rule-caucion",
    kind: "caucion",
    instrument: "Caución",
    title: `Caución colocadora a 1 día por ${fmt(amount)}`,
    amount: { currency: "ARS", amount },
    termDays: 1,
    finalAmount: { currency: "ARS", amount: final },
    netResult: { currency: "ARS", amount: final - amount },
    tna,
    fees: { currency: "ARS", amount: 0 },
    riskLevel: "bajo",
    risks: ["La tasa puede bajar en cada renovación.", "La plata queda colocada hasta mañana."],
    explanation: `Prestás los pesos que no usás por un día, con garantía del mercado. Mañana vuelven a estar disponibles. El resultado es antes de comisiones: ${FEE_AT_VALIDATION}`,
    order: { type: "caucion", currency: "ARS", amount, termDays: 1 },
  };
}

function mepProposal(amount: number, mep: number, feeRate: number | null): RuleProposal {
  const fees = feeRate != null && feeRate > 0 ? amount * feeRate : 0;
  const usd = (amount - fees) / mep;
  const feeNote =
    feeRate != null && feeRate > 0
      ? `Descontamos ${(feeRate * 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })}% de comisión, lo que IOL te cobró en tus últimas órdenes.`
      : `El monto es antes de comisiones: ${FEE_AT_VALIDATION}`;
  return {
    id: "rule-mep",
    kind: "mep",
    instrument: "AL30 (paso 1 del MEP)",
    title: `Comprar AL30 por ${fmt(amount)} (paso 1 del MEP)`,
    amount: { currency: "ARS", amount },
    termDays: 1,
    finalAmount: { currency: "USD", amount: usd },
    netResult: { currency: "USD", amount: usd },
    fees: { currency: "ARS", amount: fees },
    riskLevel: "medio",
    risks: ["Si el dólar baja, perdés contra quedarte en pesos.", "Hay que firmar una declaración jurada."],
    explanation: `Esta orden solo compra bonos AL30 en pesos (paso 1). Los dólares llegan cuando, después del plazo mínimo, vendés esos bonos como AL30D (paso 2, una orden aparte). El monto en dólares es una estimación con el MEP de hoy. ${feeNote}`,
    order: { type: "order", symbol: "AL30", market: "BCBA", side: "buy", amount, settlementTerm: "t1" },
  };
}

/** ¿Se activa la regla con este saldo? Si se activa, qué propone. */
export function evaluateRule(
  rule: StandingRule,
  balance: Pick<Balance, "ars">,
  ref: ReferenceRates,
): RuleEvaluation {
  const info = RULE_TEMPLATES[rule.template];
  const steps = [`Tenés ${fmt(balance.ars)} en pesos disponibles.`, `Tu regla deja siempre ${fmt(rule.keepArs)} sin tocar.`];

  if (!rule.enabled) {
    return { fired: false, ruleId: rule.id, reason: "La regla está pausada.", steps: [...steps, "La regla está pausada: no hacemos nada."] };
  }

  const idle = Math.floor(balance.ars - rule.keepArs);
  const min = rule.template === "caucion_ociosa" ? CAUCION_MIN_ARS : MEP_MIN_ARS;
  if (idle < min) {
    const reason =
      idle <= 0
        ? `No hay pesos de sobra: tenés ${fmt(balance.ars)} y querés dejar ${fmt(rule.keepArs)}.`
        : `Sobran ${fmt(idle)}, menos que el mínimo de ${fmt(min)}.`;
    return { fired: false, ruleId: rule.id, reason, steps: [...steps, reason, "No se activa."] };
  }

  const rate = rule.template === "caucion_ociosa" ? ref.caucionTna : ref.mep;
  if (rate == null || !(rate > 0)) {
    const reason =
      rule.template === "caucion_ociosa"
        ? "IOL no informó la tasa de caución a 1 día: no podemos estimar la propuesta."
        : "IOL no informó el dólar MEP (AL30/AL30D): no podemos estimar la propuesta.";
    return { fired: false, ruleId: rule.id, reason, steps: [...steps, `Sobran ${fmt(idle)}.`, reason, "No se activa."] };
  }
  const proposal = rule.template === "caucion_ociosa" ? caucionProposal(idle, rate) : mepProposal(idle, rate, ref.orderFeeRate);
  const what = rule.template === "caucion_ociosa" ? "colocarlos en caución a 1 día" : "comprar AL30, el primer paso para pasarlos a dólar MEP";
  return {
    fired: true,
    ruleId: rule.id,
    reason: `Sobran ${fmt(idle)}: la regla propone ${what}.`,
    steps: [
      ...steps,
      `Sobran ${fmt(idle)}, más que el mínimo de ${fmt(min)}: la regla «${info.title}» se activa.`,
      `Propuesta: ${what}. Nada se ejecuta hasta que IOL lo valide y vos lo confirmes.`,
    ],
    proposal,
  };
}

/** Nombre de la regla para mostrar y para la traza. */
export function ruleLabel(rule: StandingRule): string {
  return `${RULE_TEMPLATES[rule.template].title} (dejar ${fmt(rule.keepArs)} disponible)`;
}

// ---------- Persistencia: el backend guarda las reglas; acá solo se validan ----------

export const RULES_STORAGE_KEY = "blindame:reglas";

function isRule(value: unknown): value is StandingRule {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    (r.template === "caucion_ociosa" || r.template === "excedente_mep") &&
    typeof r.keepArs === "number" &&
    Number.isFinite(r.keepArs) &&
    typeof r.enabled === "boolean" &&
    typeof r.createdAt === "string"
  );
}

/** Lee las reglas guardadas. Si el JSON está roto o mal formado, descarta lo que no sirve. */
export function parseRules(raw: string | null): StandingRule[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    return Array.isArray(data) ? data.filter(isRule) : [];
  } catch {
    return [];
  }
}

export function newRule(template: RuleTemplate, keepArs: number, now = new Date()): StandingRule {
  return {
    id: `regla-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    template,
    keepArs: Math.max(0, Math.round(keepArs)),
    enabled: true,
    createdAt: now.toISOString(),
  };
}
