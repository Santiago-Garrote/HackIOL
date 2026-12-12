import type { Option } from "../contracts.js";

/**
 * Ajustes del neto por plazo de liquidación, liquidez y riesgo (#71, M2-R3).
 *
 * Corre sobre las opciones ya armadas, antes del ranker. Devuelve copias con el mismo `id`.
 * Solo el plazo de liquidación cambia números; liquidez y riesgo se explican en texto, porque
 * `finalAmount` es lo que tenés al final y no le restamos plata que no se pierde (el ranker ya usa
 * el riesgo para desempatar según el perfil).
 *
 * Se aplica por la forma de la orden, no por el tipo de instrumento, así sirve para opciones nuevas.
 */

/** Días sin rendir por liquidar en t1: la plata sale de tu cuenta un día hábil después. */
export const T1_IDLE_DAYS = 1;
/** Días de parking del MEP: entre comprar el bono en pesos y venderlo en dólares. */
export const MEP_PARKING_DAYS = 1;

export interface AdjustContext {
  /** Dólar MEP de hoy, para pasar a dólares el costo de un día sin rendir en pesos. */
  mep: number;
}

/**
 * Tasa del día sin rendir: la TNA de la caución de la misma lista (lo que te pagaría IOL por
 * prestar ese día), y si no hay caución, la TNA de la propia opción. `undefined` si no hay ninguna.
 */
export function idleDayRate(option: Option, all: readonly Option[]): number | undefined {
  const caucion = all.find((o) => o.kind === "caucion" && o.tna !== undefined && o.tna > 0);
  if (caucion?.tna !== undefined) return caucion.tna;
  return option.tna !== undefined && option.tna > 0 ? option.tna : undefined;
}

export function applyAdjustments(options: readonly Option[], ctx: AdjustContext): Option[] {
  return options.map((option) => adjust(option, options, ctx));
}

function adjust(option: Option, all: readonly Option[], ctx: AdjustContext): Option {
  const isOrder = option.order.type === "order";
  const isMep = option.kind === "mep" || (isOrder && option.finalAmount.currency === "USD" && option.amount.currency === "ARS");
  const isT1 = option.order.type === "order" && option.order.settlementTerm === "t1";
  const idleDays = isMep ? MEP_PARKING_DAYS : isT1 ? T1_IDLE_DAYS : 0;

  const texts: string[] = [];
  const risks = [...option.risks];
  let { finalAmount, netResult, breakevenMep } = option;

  // 1. Plazo de liquidación.
  if (idleDays > 0 && option.amount.currency === "ARS") {
    const rate = idleDayRate(option, all);
    const why = isMep
      ? `Por el parking de ${dias(idleDays)} del MEP tus pesos quedan ${dias(idleDays)} sin rendir`
      : `La orden liquida en t1: tus pesos quedan ${dias(idleDays)} sin rendir hasta que se acredita la compra`;
    if (rate === undefined) {
      texts.push(`${why}; no tenemos una tasa de IOL para estimar cuánto te cuesta, así que no lo restamos.`);
    } else {
      const costArs = option.amount.amount * rate * (idleDays / 365);
      const rateText = `${pct(rate)} de TNA, ${all.some((o) => o.kind === "caucion" && o.tna === rate) ? "la de la caución de IOL" : "la de esta misma opción"}`;
      if (finalAmount.currency === "ARS") {
        finalAmount = { ...finalAmount, amount: round2(finalAmount.amount - costArs) };
        netResult = { ...netResult, amount: round2(finalAmount.amount - option.amount.amount) };
        texts.push(
          `${why}: lo que dejás de ganar ese día (${ars(costArs)}, a ${rateText}) ya está restado. ` +
            `Con eso, al final tenés ${ars(finalAmount.amount)} (ganás ${ars(netResult.amount)}).`,
        );
      } else if (ctx.mep > 0) {
        const costUsd = costArs / ctx.mep;
        const newUsd = round2(finalAmount.amount - costUsd);
        if (breakevenMep !== undefined && newUsd > 0) breakevenMep = round2((breakevenMep * finalAmount.amount) / newUsd);
        // En las opciones en dólares `netResult` es el total final (ver contracts.ts).
        const sameAsFinal = netResult.currency === finalAmount.currency && netResult.amount === finalAmount.amount;
        finalAmount = { ...finalAmount, amount: newUsd };
        if (sameAsFinal) netResult = { ...netResult, amount: newUsd };
        texts.push(
          `${why}: lo que dejás de ganar ese día (${ars(costArs)}, a ${rateText}, US$${num(costUsd)} al MEP de hoy) ya está restado. ` +
            `Con eso te quedan US$${num(newUsd)}` +
            (breakevenMep !== undefined ? ` y te conviene si el dólar MEP supera los ${ars(breakevenMep)}.` : "."),
        );
      }
    }
    if (!risks.some((r) => /parking|t1|liquida/i.test(r))) {
      risks.push(
        isMep
          ? `Parking de ${dias(idleDays)}: en ese tiempo la plata no rinde y el precio de los bonos puede moverse.`
          : `Liquidación t1: la plata queda ${dias(idleDays)} sin rendir antes de invertirse.`,
      );
    }
  }

  // 2. Liquidez.
  if (option.order.type === "caucion" || option.kind === "caucion") {
    texts.push("Liquidez: la plata queda inmovilizada hasta el vencimiento; no le restamos nada por eso, pero no la podés usar antes.");
    if (!risks.some((r) => /inmovilizada/i.test(r))) risks.push("La plata queda inmovilizada hasta el vencimiento.");
  } else if (option.kind === "fci") {
    texts.push("Liquidez: la podés rescatar antes; el rescate tarda lo que diga el reglamento del fondo y el valor de la cuota puede moverse.");
  } else if (finalAmount.currency === "USD") {
    texts.push("Liquidez: una vez que tenés los dólares, los podés usar o vender cuando quieras; no le restamos nada por eso.");
  } else if (isOrder) {
    texts.push(
      "Liquidez: la podés vender antes del vencimiento, pero al precio de ese día; el número supone que la tenés hasta el final.",
    );
    if (!risks.some((r) => /antes del vencimiento/i.test(r))) {
      risks.push("Si la vendés antes del vencimiento, el precio puede ser menor y ganar menos o perder.");
    }
  }

  // 3. Riesgo.
  texts.push(RISK_TEXT[option.riskLevel]);

  return {
    ...option,
    finalAmount,
    netResult,
    ...(breakevenMep !== undefined ? { breakevenMep } : {}),
    risks,
    explanation: [option.explanation, ...texts].join(" "),
  };
}

const RISK_TEXT: Record<Option["riskLevel"], string> = {
  bajo: "Riesgo bajo: el número no tiene descuento por riesgo; si dos opciones dejan lo mismo, va primero la de menos riesgo.",
  medio:
    "Riesgo medio: el resultado puede salir distinto del calculado; no lo descontamos del número, pero para un perfil conservador pesa en contra al desempatar.",
  alto: "Riesgo alto: el resultado puede salir bastante peor que el calculado; no lo descontamos del número, pero para perfiles conservador y moderado pesa en contra al desempatar.",
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ars = (n: number) => `$${num(n)}`;
const pct = (rate: number) => `${(rate * 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })}%`;
const dias = (n: number) => (n === 1 ? "1 día" : `${n} días`);
