import type { InstrumentKind, Money, Option, Profile, RiskLevel } from "../contracts.js";

export interface RankContext {
  profile: Profile;
  /** Dólar MEP de hoy, para pasar a pesos las opciones que terminan en dólares. */
  mep: number;
  /**
   * Shock por tipo de instrumento del análogo del Stress test (#82), decimal. Solo
   * desempata: a igual resultado y riesgo, va primero la que menos perdería si se
   * repite el análogo. Sin shock para un tipo, cuenta como 0.
   */
  shocks?: Partial<Record<InstrumentKind, number>>;
}

/**
 * Cuánto pesa el riesgo de cada opción según el perfil. Solo desempata: a igual
 * resultado en pesos, va primero la de menor penalidad. El conservador penaliza el
 * riesgo alto (y algo el medio), el moderado solo el alto y el agresivo nada.
 */
const RISK_PENALTY: Record<Profile, Record<RiskLevel, number>> = {
  conservador: { bajo: 0, medio: 1, alto: 2 },
  moderado: { bajo: 0, medio: 0, alto: 1 },
  agresivo: { bajo: 0, medio: 0, alto: 0 },
};

const toArs = (money: Money, mep: number): number =>
  money.currency === "ARS" ? money.amount : money.amount * mep;

/**
 * Resultado neto comparable en pesos: lo que tenés al final menos lo que pusiste,
 * todo en pesos. Las opciones en dólares se pasan con el MEP de hoy. No usa
 * `netResult` porque en las opciones en dólares es el total final, no la ganancia.
 */
export function comparableNetArs(option: Option, mep: number): number {
  return toArs(option.finalAmount, mep) - toArs(option.amount, mep);
}

const pesos = (n: number): string => `$${Math.round(Math.abs(n)).toLocaleString("es-AR")}`;

/** Cómo nombrar una opción dentro de una frase: "que la caución", "que la LECAP T15E7". */
function label(option: Option): string {
  switch (option.kind) {
    case "caucion":
      return "la caución";
    case "lecap":
      return `la LECAP ${option.instrument}`;
    case "mep":
      return "pasarte a dólar MEP";
    default:
      return option.instrument;
  }
}

function difference(diff: number, other: Option): string {
  const rounded = Math.round(diff);
  if (rounded === 0) return `Te deja lo mismo que ${label(other)}, antes de impuestos.`;
  return `Te deja ${pesos(diff)} ${rounded > 0 ? "más" : "menos"} que ${label(other)}, antes de impuestos.`;
}

/**
 * Ordena las opciones por resultado neto comparable en pesos y le suma a cada
 * `explanation` una frase comparativa. Descarta los `null`/`undefined`. No cambia
 * ningún número: devuelve copias en las que solo cambia `explanation`.
 */
export function rankOptions(options: ReadonlyArray<Option | null | undefined>, ctx: RankContext): Option[] {
  const penalty = RISK_PENALTY[ctx.profile];
  const shockOf = (o: Option): number => ctx.shocks?.[o.kind] ?? 0;
  const scored = options
    .filter((o): o is Option => o != null)
    .map((option, index) => {
      const net = comparableNetArs(option, ctx.mep);
      return { option, index, net, key: Number.isFinite(net) ? Math.round(net) : -Infinity };
    });

  scored.sort(
    (a, b) =>
      (a.key === b.key ? 0 : b.key > a.key ? 1 : -1) ||
      penalty[a.option.riskLevel] - penalty[b.option.riskLevel] ||
      shockOf(b.option) - shockOf(a.option) ||
      a.index - b.index,
  );

  const total = scored.length;
  const top = scored[0];
  const caucion = scored.find((s) => s.option.kind === "caucion");

  return scored.map((s, rank) => {
    const { option, net } = s;
    const extra: string[] = [];

    if (option.finalAmount.currency === "USD") {
      extra.push(
        `En pesos lo comparamos con el dólar MEP de hoy (${pesos(ctx.mep)}): cuánto te deja en pesos depende de cuánto valga el dólar al final del plazo.`,
      );
    }

    if (option.breakevenMep !== undefined && Number.isFinite(option.breakevenMep)) {
      extra.push(
        option.finalAmount.currency === "USD"
          ? `Deja más que quedarte en pesos solo si al final del plazo el dólar MEP pasa los ${pesos(option.breakevenMep)}.`
          : `Pasarte a dólares deja más que esta opción solo si al final del plazo el dólar MEP pasa los ${pesos(option.breakevenMep)}.`,
      );
    }

    if (total === 1) {
      extra.push("Es la única opción que pudimos comparar para este monto y plazo, antes de impuestos.");
    } else if (rank === 0) {
      const vsCaucion = caucion && caucion !== s ? Math.round(net - caucion.net) : 0;
      extra.push(
        vsCaucion > 0
          ? `Es la que más te deja de las ${total} que comparamos: ${pesos(vsCaucion)} más que la caución, antes de impuestos.`
          : `Es la que más te deja de las ${total} que comparamos, antes de impuestos.`,
      );
    } else {
      const reference = caucion && caucion !== s ? caucion : top;
      extra.push(difference(net - reference.net, reference.option));
    }

    return { ...option, explanation: [option.explanation, ...extra].join(" ") };
  });
}
