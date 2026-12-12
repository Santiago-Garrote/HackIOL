import type { InstrumentKind, Option, Profile } from "../contracts.js";

/**
 * Allow-list de tipos de instrumento por perfil (PRODUCT.md):
 * - conservador: caución, LECAP, MEP y FCI money market (los bonos en USD son riesgo "alto");
 * - moderado: lo mismo más bonos en pesos y en dólares;
 * - agresivo: todo.
 *
 * Los únicos FCI que arma el Recomendador son money market, así que `fci` entra en conservador.
 */
const CONSERVADOR: ReadonlySet<InstrumentKind> = new Set<InstrumentKind>(["caucion", "lecap", "mep", "fci"]);
const MODERADO: ReadonlySet<InstrumentKind> = new Set<InstrumentKind>([...CONSERVADOR, "bono_usd", "bono_ars"]);

export function allowedForProfile(kind: InstrumentKind, profile: Profile): boolean {
  if (profile === "agresivo") return true;
  return (profile === "moderado" ? MODERADO : CONSERVADOR).has(kind);
}

/** Ids de las opciones que le sirven a cada perfil, en el orden en que vienen (el del ranking). */
export function groupByProfile(options: Option[]): Record<Profile, string[]> {
  const ids = (profile: Profile) => options.filter((o) => allowedForProfile(o.kind, profile)).map((o) => o.id);
  return { conservador: ids("conservador"), moderado: ids("moderado"), agresivo: ids("agresivo") };
}
