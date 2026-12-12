import { describe, expect, it } from "vitest";
import { parseIntent, QUESTIONS } from "../../src/recommender/parse.js";

const ars = (amount: number) => ({ currency: "ARS", amount });
const usd = (amount: number) => ({ currency: "USD", amount });

/** 12/12/2026 a las 11:00 ART (14:00 UTC). */
const NOW = new Date("2026-12-12T14:00:00Z");

function ok(text: string) {
  const r = parseIntent(text, NOW);
  if (!r.ok) throw new Error(`"${text}" repreguntó: ${r.question}`);
  return r.intent;
}

function question(text: string) {
  const r = parseIntent(text, NOW);
  if (r.ok) throw new Error(`"${text}" no repreguntó: ${JSON.stringify(r.intent)}`);
  return r.question;
}

describe("parseIntent: montos", () => {
  it.each([
    ["Tengo $1.000.000 para 30 días", ars(1_000_000)],
    ["Tengo 1 millón para 30 días", ars(1_000_000)],
    ["tengo 1M para 30 dias", ars(1_000_000)],
    ["tengo un palo para 30 días", ars(1_000_000)],
    ["500 mil a 30 días", ars(500_000)],
    ["500k por 30 días", ars(500_000)],
    ["$1.5 millones para 30 días", ars(1_500_000)],
    ["$1,5 millones para 30 días", ars(1_500_000)],
    ["un millón y medio para 30 días", ars(1_500_000)],
    ["tengo 250000 pesos para 30 días", ars(250_000)],
    ["USD 5.000 para 30 días", usd(5_000)],
    ["5000 dólares para 30 días", usd(5_000)],
    ["u$s 2.500 por 30 días", usd(2_500)],
  ])("%s", (text, amount) => {
    expect(ok(text).amount).toEqual(amount);
  });
});

describe("parseIntent: plazos", () => {
  it.each([
    ["$1.000.000 por 30 días", 30],
    ["$1.000.000 por un mes", 30],
    ["$1.000.000 por 2 meses", 60],
    ["$1.000.000 por dos meses", 60],
    ["$1.000.000 por una semana", 7],
    ["$1.000.000 por 1 día", 1],
    ["$1.000.000 hasta fin de mes", 19],
  ])("%s", (text, termDays) => {
    expect(ok(text).termDays).toBe(termDays);
  });

  it("plazo antes que el monto: no confunde los días con el monto", () => {
    expect(ok("Para 30 días tengo 500 mil")).toEqual({ amount: ars(500_000), termDays: 30 });
  });

  it('"2 meses" no se lee como 2 millones', () => {
    expect(ok("Tengo 500 mil por 2 meses")).toEqual({ amount: ars(500_000), termDays: 60 });
  });

  it("un mismo plazo dicho dos veces no es ambiguo", () => {
    expect(ok("$1.000.000 por 30 días (un mes)").termDays).toBe(30);
  });
});

describe("parseIntent: objetivo", () => {
  it('"pasar a dólares" → dolarizar, y el monto sigue en pesos', () => {
    expect(ok("Tengo $1.000.000 para 30 días, quiero pasar a dólares")).toEqual({
      amount: ars(1_000_000),
      termDays: 30,
      goal: "dolarizar",
    });
  });

  it("dolarizarme también es dolarizar", () => {
    expect(ok("Quiero dolarizarme con 1 palo en un mes").goal).toBe("dolarizar");
  });

  it("sin objetivo, no hay goal", () => {
    expect(ok("Tengo $1.000.000 para 30 días")).not.toHaveProperty("goal");
  });
});

describe("parseIntent: repreguntas", () => {
  it("sin monto pregunta cuánta plata", () => {
    expect(question("Quiero invertir por 30 días")).toBe(QUESTIONS.amount);
  });

  it("sin plazo pregunta para cuántos días", () => {
    expect(question("Tengo $1.000.000")).toBe("¿Para cuántos días? Por ejemplo: 30 días o 2 meses.");
  });

  it("sin nada pregunta las dos cosas", () => {
    expect(question("Hola, quiero invertir")).toBe(QUESTIONS.both);
    expect(question("")).toBe(QUESTIONS.both);
  });

  it("dos montos distintos es ambiguo", () => {
    expect(question("Tengo $1.000.000 pero quiero invertir 500 mil por 30 días")).toBe(QUESTIONS.manyAmounts);
  });

  it("dos plazos distintos es ambiguo", () => {
    expect(question("$1.000.000 por 60 días o 3 meses")).toBe(QUESTIONS.manyTerms);
  });

  it("monto cero repregunta", () => {
    expect(question("$0 por 30 días")).toBe(QUESTIONS.amount);
  });

  it("plazo cero repregunta", () => {
    expect(question("$1.000.000 por 0 días")).toBe(QUESTIONS.term);
  });

  it("fin de mes el último día del mes repregunta el plazo", () => {
    const r = parseIntent("$1.000.000 hasta fin de mes", new Date("2026-12-31T15:00:00Z"));
    expect(r).toEqual({ ok: false, question: QUESTIONS.term });
  });
});
