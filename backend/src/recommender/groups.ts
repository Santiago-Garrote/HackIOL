import type { InstrumentKind, Option, Profile } from "../contracts.js";

/**
 * Allow-list de tipos de instrumento por perfil (PRODUCT.md):
 * - conservador: caución, LECAP, bonos en USD, MEP y FCI money market;
 * - moderado: lo mismo más bonos en pesos;
 * - agresivo: todo.
 *
 * Los únicos FCI que arma el Recomendador son money market, así que `fci` entra en conservador.
 */
const CONSERVADOR: ReadonlySet<InstrumentKind> = new Set<InstrumentKind>(["caucion", "lecap", "bono_usd", "mep", "fci"]);
const MODERADO: ReadonlySet<InstrumentKind> = new Set<InstrumentKind>([...CONSERVADOR, "bono_ars"]);

export function allowedForProfile(kind: InstrumentKind, profile: Profile): boolean {
  if (profile === "agresivo") return true;
  return (profile === "moderado" ? MODERADO : CONSERVADOR).has(kind);
}

/** Ids de las opciones que le sirven a cada perfil, en el orden en que vienen (el del ranking). */
export function groupByProfile(options: Option[]): Record<Profile, string[]> {
  const ids = (profile: Profile) => options.filter((o) => allowedForProfile(o.kind, profile)).map((o) => o.id);
  return { conservador: ids("conservador"), moderado: ids("moderado"), agresivo: ids("agresivo") };
}
