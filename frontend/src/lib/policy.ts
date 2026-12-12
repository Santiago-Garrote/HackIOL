import type { InstrumentKind, Option, Profile } from "./contracts";

/**
 * Política de perfil en código (#77).
 *
 * El perfil le llega a la IA como instrucción, pero la última palabra la tiene este
 * chequeo: corre antes de cualquier `validate_*` y, si el instrumento no está en la
 * lista del perfil, la orden no sale. Es una función pura para poder usarla igual en
 * el backend (o el mock que lo reemplaza) y en el frontend, como defensa en
 * profundidad.
 */

export type PolicyDecision = { allowed: true } | { allowed: false; reason: string };

/** Tipos de instrumento que cada perfil puede operar. */
export const PROFILE_ALLOW_LIST: Record<Profile, readonly InstrumentKind[]> = {
  conservador: ["caucion", "lecap", "bono_usd", "mep"],
  moderado: ["caucion", "lecap", "bono_usd", "mep", "bono_ars"],
  agresivo: ["caucion", "lecap", "bono_usd", "mep", "bono_ars", "accion", "cedear", "fci", "opcion"],
};

/** Cómo se nombra cada tipo de instrumento en los mensajes (en plural). */
const KIND_LABEL: Record<InstrumentKind, string> = {
  caucion: "cauciones",
  lecap: "LECAPs",
  bono_usd: "bonos en dólares",
  bono_ars: "bonos en pesos",
  mep: "pasarse a dólar MEP",
  accion: "acciones",
  cedear: "CEDEARs",
  opcion: "opciones",
  fci: "fondos comunes de inversión",
};

const PROFILE_ORDER: readonly Profile[] = ["conservador", "moderado", "agresivo"];

/**
 * Compra de un put en BYMA. Los tickers de opciones son base (3 letras) + C (call)
 * o V (put) + base de ejercicio + vencimiento: "GFGV6500AB" es un put de GGAL.
 *
 * Que el put sea "de protección" también requiere tener el subyacente en cartera, y
 * eso la opción sola no lo dice: este chequeo solo garantiza que sea una compra de
 * put (riesgo acotado a la prima), nunca una venta ni un call.
 */
function isPutPurchase(option: Option): boolean {
  const { order } = option;
  return order.type === "order" && order.side === "buy" && order.market === "BCBA" && /^[A-Z]{3}V\d/.test(order.symbol);
}

/** "agresivo" o "moderado o agresivo": los perfiles que sí permiten este tipo. */
function profilesAllowing(kind: InstrumentKind): string {
  const names = PROFILE_ORDER.filter((p) => PROFILE_ALLOW_LIST[p].includes(kind));
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} o ${names[names.length - 1]}`;
}

/** ¿Este perfil puede operar esta opción? Si no, `reason` explica por qué en castellano llano. */
export function checkPolicy(profile: Profile, option: Option): PolicyDecision {
  const { kind, order } = option;

  // Vender algo que ya tenés baja el riesgo (por ejemplo, el stop-loss del Auto
  // inversor, #94): se permite con cualquier perfil. Vender opciones no: eso es lanzar.
  if (kind !== "opcion" && order.type === "order" && order.side === "sell") return { allowed: true };

  if (!PROFILE_ALLOW_LIST[profile].includes(kind)) {
    const target = profilesAllowing(kind);
    const hint = kind === "opcion" ? `${target}, y solo para comprar puts de protección` : target;
    return {
      allowed: false,
      reason: `Bloqueado: tu perfil ${profile} no permite ${KIND_LABEL[kind]}. Si querés operar esto, cambiá tu perfil a ${hint}.`,
    };
  }

  if (kind === "opcion" && !isPutPurchase(option)) {
    return {
      allowed: false,
      reason:
        "Bloqueado: con opciones solo podés comprar puts para proteger una posición que ya tenés. Esta operación no es una compra de put.",
    };
  }

  return { allowed: true };
}
