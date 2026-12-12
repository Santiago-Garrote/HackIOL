import { describe, expect, it } from "vitest";
import type { InstrumentKind, Option } from "../../src/contracts.js";
import { allowedForProfile, groupByProfile } from "../../src/recommender/groups.js";

const opt = (id: string, kind: InstrumentKind) => ({ id, kind }) as Option;

describe("allowedForProfile", () => {
  it("conservador: caución, LECAP, MEP y FCI (bonos USD no: son riesgo alto)", () => {
    for (const k of ["caucion", "lecap", "mep", "fci"] as const) expect(allowedForProfile(k, "conservador")).toBe(true);
    for (const k of ["bono_usd", "bono_ars", "accion", "cedear", "opcion"] as const) expect(allowedForProfile(k, "conservador")).toBe(false);
  });

  it("moderado: lo de conservador más bonos en pesos y en dólares", () => {
    for (const k of ["caucion", "lecap", "bono_usd", "mep", "fci", "bono_ars"] as const) expect(allowedForProfile(k, "moderado")).toBe(true);
    for (const k of ["accion", "cedear", "opcion"] as const) expect(allowedForProfile(k, "moderado")).toBe(false);
  });

  it("agresivo: todo", () => {
    for (const k of ["caucion", "bono_ars", "accion", "cedear", "opcion"] as const) expect(allowedForProfile(k, "agresivo")).toBe(true);
  });
});

describe("groupByProfile", () => {
  it("agrupa los ids respetando el orden del ranking", () => {
    const ranked = [opt("a", "accion"), opt("b", "bono_ars"), opt("l", "lecap"), opt("c", "caucion"), opt("m", "mep")];
    expect(groupByProfile(ranked)).toEqual({
      conservador: ["l", "c", "m"],
      moderado: ["b", "l", "c", "m"],
      agresivo: ["a", "b", "l", "c", "m"],
    });
  });

  it("sin opciones devuelve grupos vacíos", () => {
    expect(groupByProfile([])).toEqual({ conservador: [], moderado: [], agresivo: [] });
  });
});
