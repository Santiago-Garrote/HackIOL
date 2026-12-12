import type { InstrumentKind, Money, Option } from "../contracts.js";
import { addStep } from "../traces/store.js";

/**
 * Impuestos en el neto (#80, M3-R1): estimado para una persona humana residente en Argentina.
 *
 * No hay alícuotas escritas a mano: las reglas salen solo de la búsqueda en internet
 * (`tax-rules-source.ts`, validadas y persistidas en el KV). Si no hay reglas (sin IA, la búsqueda
 * falló o no trajo ese tipo de instrumento), la opción queda con los impuestos SIN ESTIMAR y lo dice
 * en riesgos, explicación y traza, sin inventar una alícuota.
 *
 * No cambia los números de `Option` (`finalAmount` sigue siendo antes de impuestos, como dice el
 * contrato), y el ranking compara siempre antes de impuestos: una opción no sube por tener el
 * impuesto sin estimar.
 */

export interface TaxRule {
  /** Alícuota sobre la ganancia en pesos (0 = exento). */
  rate: number;
  /** El supuesto, en castellano llano. */
  assumption: string;
  /** La norma en pocas palabras. */
  basis?: string;
  /** La fuente principal (URL). */
  sourceUrl?: string;
  /** Cuándo se buscó en internet (ISO 8601). */
  fetchedAt: string;
}

export type TaxRules = Partial<Record<InstrumentKind, TaxRule>>;

/** Tipos de instrumento cuya regla se busca en internet, con una descripción neutra (sin afirmar normativa). */
export const TAX_KINDS: Partial<Record<InstrumentKind, string>> = {
  caucion: "caución bursátil colocadora en pesos (interés)",
  lecap: "LECAP y BONCAP, letras y bonos del Tesoro en pesos a tasa fija (interés y resultado por venta o rescate)",
  bono_ars: "títulos públicos nacionales en pesos (intereses y resultado por venta)",
  bono_usd: "títulos públicos nacionales en dólares (intereses, resultado por venta y diferencia de cambio)",
  mep: "compra y venta de dólar MEP con bonos (diferencia de cambio para una persona humana)",
  fci: "rescate de cuotapartes de un fondo común de inversión abierto money market en pesos",
};

/** Por qué no hay reglas de internet. */
export type TaxRulesMissingReason = "sin-ia" | "busqueda-fallo";

/** Lo que entra a `applyTaxes`: las reglas válidas (vacías si no hay) y por qué faltan. */
export interface TaxRulesInput {
  rules: TaxRules;
  /** Si no hay ninguna regla: por qué. */
  reason?: TaxRulesMissingReason;
}

/**
 * Aclaración, sin afirmar alícuotas: Bienes Personales depende del patrimonio total y no se estima.
 */
const EXCLUDED = "No incluye Bienes Personales: no lo estimamos porque depende de tu patrimonio total.";

export interface TaxContext {
  /** Dólar MEP de hoy, para pasar a pesos las opciones en dólares. */
  mep: number;
}

/** Ganancia en pesos antes de impuestos (lo que tenés al final menos lo que pusiste). */
export function grossGainArs(option: Option, mep: number): number {
  const toArs = (m: Money) => (m.currency === "ARS" ? m.amount : m.amount * mep);
  return toArs(option.finalAmount) - toArs(option.amount);
}

export function estimateTax(
  option: Option,
  mep: number,
  rules: TaxRules = {},
): { rule?: TaxRule; gain: number; tax: number | null; after: number | null } {
  const rule = rules[option.kind];
  const gain = grossGainArs(option, mep);
  if (!rule) return { gain, tax: null, after: null };
  const tax = gain > 0 ? round2(gain * rule.rate) : 0;
  return { rule, gain, tax, after: round2(gain - tax) };
}

/** Por qué este tipo de instrumento queda sin estimar. */
export function missingTaxReason(kind: InstrumentKind, input: TaxRulesInput): string {
  if (input.reason === "sin-ia") return "no hay IA configurada para buscar la normativa vigente en internet";
  if (input.reason === "busqueda-fallo") return "la búsqueda de la normativa vigente en internet falló";
  if (!TAX_KINDS[kind]) return "no buscamos la regla de este tipo de instrumento";
  return "la búsqueda en internet no trajo una regla válida para este tipo de instrumento";
}

export function applyTaxes(options: readonly Option[], ctx: TaxContext, input: TaxRulesInput = { rules: {} }): Option[] {
  return options.map((option) => {
    const { rule, gain, tax, after } = estimateTax(option, ctx.mep, input.rules);
    const usd = option.finalAmount.currency === "USD";
    const verb = gain < 0 ? "perdés" : "ganás";
    const before = `${verb} ${ars(Math.abs(gain))}${usd ? " en pesos al dólar MEP de hoy" : ""}`;

    if (!rule || tax == null || after == null) {
      const why = missingTaxReason(option.kind, input);
      const text =
        `Impuestos sin estimar: ${why}. El resultado es antes de impuestos (${before}) y la comparación con las otras ` +
        `opciones también es antes de impuestos. Consultá a tu contador.`;
      addStep(option.traceId, "reasoning", `Impuestos de ${option.title}: sin estimar (${why})`, {
        optionId: option.id,
        kind: option.kind,
        profile: "persona humana residente",
        status: "sin estimar",
        reason: why,
        rate: null,
        netBeforeTaxArs: round2(gain),
        taxArs: null,
        netAfterTaxArs: null,
      });
      return {
        ...option,
        risks: [...option.risks, `Impuestos sin estimar: ${why}.`],
        explanation: `${option.explanation} ${text}`,
      };
    }

    let text =
      `Impuestos (estimado, consultá a tu contador): para una persona humana residente, ${rule.assumption}. ` +
      (tax === 0
        ? `Antes de impuestos ${before}; después de impuestos, lo mismo.`
        : `Antes de impuestos ${before}; después de un impuesto estimado de ${ars(tax)}, ${after < 0 ? "perdés" : "ganás"} ${ars(Math.abs(after))}.`) +
      ` ${EXCLUDED}`;
    text += ` Regla buscada en internet el ${fecha(rule.fetchedAt)}${rule.sourceUrl ? ` (fuente: ${rule.sourceUrl})` : ""}.`;
    addStep(option.traceId, "reasoning", `Impuestos de ${option.title}: ${ars(gain)} antes, ${ars(after)} después (estimado)`, {
      optionId: option.id,
      kind: option.kind,
      profile: "persona humana residente",
      status: "estimado",
      rate: rule.rate,
      assumption: rule.assumption,
      netBeforeTaxArs: round2(gain),
      taxArs: tax,
      netAfterTaxArs: after,
      excluded: EXCLUDED,
      ruleSource: "internet",
      ...(rule.basis ? { basis: rule.basis } : {}),
      ...(rule.sourceUrl ? { sourceUrl: rule.sourceUrl } : {}),
      fetchedAt: rule.fetchedAt,
    });
    return { ...option, explanation: `${option.explanation} ${text}` };
  });
}

export const fecha = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const ars = (n: number) =>
  `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
