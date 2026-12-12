import type { Currency, RecommendResponse } from "../contracts.js";

/** Lo que entendimos del texto del usuario. */
export type Intent = RecommendResponse["intent"];

/** O entendimos monto y plazo, o devolvemos una repregunta en castellano. */
export type ParseResult = { ok: true; intent: Intent } | { ok: false; question: string };

export const QUESTIONS = {
  both: 'Contame cuánta plata querés invertir y por cuántos días. Por ejemplo: "Tengo $1.000.000 para 30 días".',
  amount: "¿Cuánta plata querés invertir? Por ejemplo: $500.000 o 1 millón.",
  manyAmounts: "Mencionaste más de un monto. ¿Cuánta plata querés invertir?",
  term: "¿Para cuántos días? Por ejemplo: 30 días o 2 meses.",
  manyTerms: "Mencionaste más de un plazo. ¿Para cuántos días?",
} as const;

/** Días máximos que aceptamos (10 años); más que eso es casi seguro un error de tipeo. */
const MAX_TERM_DAYS = 3650;

const WORD_NUMBERS: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, noventa: 90,
  cien: 100, ciento: 100, doscientos: 200, trescientos: 300, quinientos: 500, medio: 0.5, media: 0.5,
};

/** Palabras que, después de un número escrito en letras, indican monto o plazo. */
const UNIT_AFTER_WORD = "(?:dias?|semanas?|mes(?:es)?|anos?|millon(?:es)?|palos?|mil|lucas?)";

const AMOUNT_UNITS: Record<string, number> = {
  millon: 1_000_000, millones: 1_000_000, palo: 1_000_000, palos: 1_000_000,
  mil: 1_000, k: 1_000, luca: 1_000, lucas: 1_000, m: 1_000_000,
};

const USD_BEFORE = /^(?:usd|us\$|u\$s|u\$d)$/;
const USD_AFTER = /^(?:dolares|dolar|usd|u\$s|verdes?)$/;

/**
 * Texto libre → monto y plazo. Si falta algo o es ambiguo, repregunta: nunca inventa números.
 * `now` solo se usa para "hasta fin de mes" / "fin de año" (fecha en hora argentina).
 */
export function parseIntent(text: string, now: Date = new Date()): ParseResult {
  let t = normalize(text);

  const terms = extractTerms(t, now);
  t = terms.rest;
  const amounts = extractAmounts(t);

  const termValues = unique(terms.values);
  const amountKeys = unique(amounts.map((a) => `${a.currency}:${a.amount}`));

  if (amountKeys.length === 0 && termValues.length === 0) return ask(QUESTIONS.both);
  if (amountKeys.length > 1) return ask(QUESTIONS.manyAmounts);
  if (amountKeys.length === 0 || !(amounts[0].amount > 0)) return ask(QUESTIONS.amount);
  if (termValues.length > 1) return ask(QUESTIONS.manyTerms);
  if (termValues.length === 0) return ask(QUESTIONS.term);
  const termDays = termValues[0];
  if (!(termDays >= 1 && termDays <= MAX_TERM_DAYS)) return ask(QUESTIONS.term);

  const intent: Intent = { amount: amounts[0], termDays };
  const goal = detectGoal(t);
  if (goal) intent.goal = goal;
  return { ok: true, intent };
}

function ask(question: string): ParseResult {
  return { ok: false, question };
}

function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

/** Minúsculas, sin tildes, números en letras pasados a dígitos cuando van antes de una unidad. */
function normalize(text: string): string {
  let t = text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const words = Object.keys(WORD_NUMBERS).join("|");
  t = t.replace(new RegExp(`\\b(${words})\\s+(?=${UNIT_AFTER_WORD}\\b)`, "g"), (_, w: string) => `${WORD_NUMBERS[w]} `);
  // "un millón y medio", "1 palo y medio"
  t = t.replace(/(\d+)\s*(millon(?:es)?|palos?)\s+y\s+medio\b/g, (_, n: string, u: string) => `${Number(n) + 0.5} ${u}`);
  // "mil dólares" sin número delante = 1 mil
  t = t.replace(/(^|[^\d\s.,]\s*)\bmil\b/g, (_, pre: string) => `${pre}1 mil`);
  return t;
}

/** "1.000.000" → 1000000, "1.5" → 1.5, "1,5" → 1.5, "1.000,50" → 1000.5. */
function parseNumber(raw: string): number {
  const hasDot = raw.includes(".");
  const hasComma = raw.includes(",");
  if (hasDot && hasComma) {
    const decimal = raw.lastIndexOf(".") > raw.lastIndexOf(",") ? "." : ",";
    const thousands = decimal === "." ? "," : ".";
    return Number(raw.split(thousands).join("").replace(decimal, "."));
  }
  const sep = hasDot ? "." : hasComma ? "," : null;
  if (!sep) return Number(raw);
  const thousandsShape = new RegExp(`^\\d{1,3}(?:\\${sep}\\d{3})+$`);
  if (thousandsShape.test(raw)) return Number(raw.split(sep).join(""));
  if (raw.split(sep).length > 2) return NaN;
  return Number(raw.replace(sep, "."));
}

function extractTerms(t: string, now: Date): { values: number[]; rest: string } {
  const values: number[] = [];
  const cut = (re: RegExp, toDays: (m: RegExpExecArray) => number) => {
    t = t.replace(re, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpExecArray;
      values.push(toDays(m));
      return " ";
    });
  };
  const n = (s: string) => parseNumber(s);
  cut(/(\d+(?:[.,]\d+)?)\s*dias?\b/g, (m) => n(m[1]));
  cut(/(\d+(?:[.,]\d+)?)\s*semanas?\b/g, (m) => Math.round(n(m[1]) * 7));
  cut(/(\d+(?:[.,]\d+)?)\s*mes(?:es)?\b/g, (m) => Math.round(n(m[1]) * 30));
  cut(/(\d+(?:[.,]\d+)?)\s*anos?\b/g, (m) => Math.round(n(m[1]) * 365));
  cut(/\buna\s+quincena\b|\bquincena\b/g, () => 15);
  cut(/\bfin\s+de\s+mes\b/g, () => daysToEndOf("month", now));
  cut(/\bfin\s+de\s+ano\b/g, () => daysToEndOf("year", now));
  return { values, rest: t };
}

/** Días corridos desde hoy (hora argentina, UTC−3 sin horario de verano) hasta el último día del mes o del año. */
function daysToEndOf(period: "month" | "year", now: Date): number {
  const ar = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const y = ar.getUTCFullYear();
  const m = ar.getUTCMonth();
  const today = Date.UTC(y, m, ar.getUTCDate());
  const end = period === "month" ? Date.UTC(y, m + 1, 0) : Date.UTC(y, 11, 31);
  return Math.round((end - today) / 86_400_000);
}

const AMOUNT_RE =
  /(?:(?<![a-z])(usd|us\$|u\$s|u\$d|\$)\s*)?(?<![a-z\d.,])(\d[\d.,]*\d|\d)(?:\s*(millones|millon|palos|palo|lucas|luca|mil|k|m)\b)?(?:\s+(?:de\s+)?(dolares|dolar|usd|u\$s|verdes?|pesos|ars)\b)?/g;

function extractAmounts(t: string): { currency: Currency; amount: number }[] {
  const out: { currency: Currency; amount: number }[] = [];
  for (const m of t.matchAll(AMOUNT_RE)) {
    const [, before, num, unit, after] = m;
    let amount = parseNumber(num);
    if (!Number.isFinite(amount)) continue;
    if (unit) amount *= AMOUNT_UNITS[unit];
    const usd = (before && USD_BEFORE.test(before)) || (after && USD_AFTER.test(after));
    out.push({ currency: usd ? "USD" : "ARS", amount: Math.round(amount * 100) / 100 });
  }
  return out;
}

function detectGoal(t: string): string | undefined {
  if (/\bdolariz|\b(?:pas|cambi|compr|convert|llev|invert)\w*\s+(?:(?:a|en)\s+)?(?:dolares|dolar|usd|verdes)\b/.test(t)) {
    return "dolarizar";
  }
  return undefined;
}
