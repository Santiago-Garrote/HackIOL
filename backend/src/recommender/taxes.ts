import type { InstrumentKind, Money, Option } from "../contracts.js";
import { addStep } from "../traces/store.js";

/**
 * Impuestos en el neto (#80, M3-R1): estimado para una persona humana residente en Argentina.
 *
 * No cambia `Option` ni sus números (`finalAmount` sigue siendo antes de impuestos, como dice el
 * contrato): agrega a `explanation` el neto antes y después de impuestos con el supuesto usado, y
 * deja el cálculo en la traza (`reasoning`). Es una estimación con la regla que conocemos, no
 * asesoramiento impositivo.
 */

export interface TaxRule {
  /** Alícuota sobre la ganancia en pesos (0 = exento). */
  rate: number;
  /** El supuesto, en castellano llano. */
  assumption: string;
  /** Si la regla se buscó en internet: la norma en pocas palabras. */
  basis?: string;
  /** Si la regla se buscó en internet: la fuente principal (URL). */
  sourceUrl?: string;
  /** Si la regla se buscó en internet: cuándo (ISO 8601). Sin esto, es la regla fija. */
  fetchedAt?: string;
}

/**
 * Regla por tipo de instrumento, para personas humanas residentes (Ganancias, ley 20.628 con los
 * cambios de la ley 27.541: art. 26 inc. h y u, y art. 98).
 */
export const TAX_RULES: Partial<Record<InstrumentKind, TaxRule>> = {
  caucion: {
    rate: 0,
    assumption:
      "el interés de una caución o un plazo fijo en pesos está exento de Ganancias para personas humanas residentes",
  },
  lecap: {
    rate: 0,
    assumption:
      "los intereses y la ganancia de LECAP, BONCAP y otros títulos públicos están exentos de Ganancias para personas humanas residentes",
  },
  bono_ars: {
    rate: 0,
    assumption: "los intereses y la ganancia de títulos públicos están exentos de Ganancias para personas humanas residentes",
  },
  bono_usd: {
    rate: 0,
    assumption:
      "los intereses y la ganancia de títulos públicos están exentos de Ganancias para personas humanas residentes, y la suba del dólar no se grava",
  },
  mep: {
    rate: 0,
    assumption:
      "comprar y vender el bono en el día no deja ganancia en pesos al cierre, y la diferencia de cambio de una persona humana no paga Ganancias",
  },
  fci: {
    rate: 0,
    assumption:
      "el rescate de cuotapartes de un fondo común abierto que invierte en activos exentos está exento de Ganancias para personas humanas residentes",
  },
};

const EXCLUDED = "No incluye Bienes Personales, que depende de tu patrimonio total al 31 de diciembre.";

export interface TaxContext {
  /** Dólar MEP de hoy, para pasar a pesos las opciones en dólares. */
  mep: number;
}

/** Ganancia en pesos antes de impuestos (lo que tenés al final menos lo que pusiste). */
export function grossGainArs(option: Option, mep: number): number {
  const toArs = (m: Money) => (m.currency === "ARS" ? m.amount : m.amount * mep);
  return toArs(option.finalAmount) - toArs(option.amount);
}

export type TaxRules = Partial<Record<InstrumentKind, TaxRule>>;

export function estimateTax(
  option: Option,
  mep: number,
  rules: TaxRules = TAX_RULES,
): { rule?: TaxRule; gain: number; tax: number; after: number } {
  const rule = rules[option.kind];
  const gain = grossGainArs(option, mep);
  const tax = rule && gain > 0 ? round2(gain * rule.rate) : 0;
  return { rule, gain, tax, after: round2(gain - tax) };
}

export function applyTaxes(options: readonly Option[], ctx: TaxContext, rules: TaxRules = TAX_RULES): Option[] {
  return options.map((option) => {
    const { rule, gain, tax, after } = estimateTax(option, ctx.mep, rules);
    const usd = option.finalAmount.currency === "USD";
    const verb = gain < 0 ? "perdés" : "ganás";
    const before = `${verb} ${ars(Math.abs(gain))}${usd ? " en pesos al dólar MEP de hoy" : ""}`;
    let text: string;
    if (!rule) {
      text = `Impuestos: no estimamos los impuestos de este instrumento; el neto es antes de impuestos (${before}). Consultá a tu contador.`;
    } else if (tax === 0) {
      text =
        `Impuestos (estimado, consultá a tu contador): para una persona humana residente, ${rule.assumption}. ` +
        `Antes de impuestos ${before}; después de impuestos, lo mismo. ${EXCLUDED}`;
    } else {
      text =
        `Impuestos (estimado, consultá a tu contador): para una persona humana residente, ${rule.assumption}. ` +
        `Antes de impuestos ${before}; después de un impuesto estimado de ${ars(tax)}, ${after < 0 ? "perdés" : "ganás"} ${ars(Math.abs(after))}. ${EXCLUDED}`;
    }
    if (rule?.fetchedAt) {
      text += ` Regla buscada en internet el ${fecha(rule.fetchedAt)}${rule.sourceUrl ? ` (fuente: ${rule.sourceUrl})` : ""}.`;
    }
    addStep(option.traceId, "reasoning", `Impuestos de ${option.title}: ${ars(gain)} antes, ${ars(after)} después (estimado)`, {
      optionId: option.id,
      kind: option.kind,
      profile: "persona humana residente",
      rate: rule?.rate ?? null,
      assumption: rule?.assumption ?? "sin regla para este instrumento",
      netBeforeTaxArs: round2(gain),
      taxArs: tax,
      netAfterTaxArs: after,
      excluded: EXCLUDED,
      ruleSource: rule?.fetchedAt ? "internet" : "fija",
      ...(rule?.basis ? { basis: rule.basis } : {}),
      ...(rule?.sourceUrl ? { sourceUrl: rule.sourceUrl } : {}),
      ...(rule?.fetchedAt ? { fetchedAt: rule.fetchedAt } : {}),
    });
    return { ...option, explanation: `${option.explanation} ${text}` };
  });
}

const fecha = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const ars = (n: number) =>
  `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
