import type { ScenarioRange, StressOutlook, StressScenario } from "../contracts.js";
import { askWithWebSearch, type WebSearchOptions } from "../ai/web-search.js";

const round = (n: number) => Math.round(n * 10_000) / 10_000;
const pct = (n: number) => `${n > 0 ? "+" : ""}${(n * 100).toFixed(1)}%`;

function range(values: number[]): ScenarioRange {
  if (!values.length) return { min: 0, avg: 0, max: 0 };
  return {
    min: round(Math.min(...values)),
    avg: round(values.reduce((a, b) => a + b, 0) / values.length),
    max: round(Math.max(...values)),
  };
}

/** Rango de cada fila (sin las celdas "sin datos") y del total entre las situaciones medidas. */
export function outlookRanges(scenarios: StressScenario[]): Pick<StressOutlook, "rows" | "total"> {
  const base = scenarios[0]?.impacts ?? [];
  const rows = base.map((row, i) => ({
    label: row.label.replace(/ \((sin datos|proxy:[^)]*|medido en dólares[^)]*)\)$/, ""),
    ...(row.symbol ? { symbol: row.symbol } : {}),
    ...(row.optionId ? { optionId: row.optionId } : {}),
    range: range(scenarios.map((s) => s.impacts[i]).filter((c) => c && !c.noData).map((c) => c.shockPct)),
  }));
  return { rows, total: range(scenarios.map((s) => s.total.pct)) };
}

/** true si ninguna celda de ninguna situación se pudo medir: no hay nada que resumir. */
export function allNoData(scenarios: StressScenario[]): boolean {
  return scenarios.every((s) => s.impacts.every((i) => i.noData));
}

/** Largo máximo del veredicto ("qué veríamos hoy"): una o dos frases cortas. */
export const OUTLOOK_MAX_CHARS = 220;
/** Largo máximo del `summary` y del `reason` de cada situación: una línea. */
export const SITUATION_TEXT_MAX_CHARS = 90;

/**
 * Recorta un texto a `max` caracteres sin cortar palabras: si entra al menos una frase completa,
 * corta ahí; si no, en el último espacio y con "…". Colapsa espacios.
 */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  // Fin de frase: ".", "!" o "?" seguidos de espacio (no corta en "18.5%").
  let end = -1;
  for (const m of t.slice(0, max + 1).matchAll(/[.!?](?=\s)/g)) if ((m.index ?? max) < max) end = m.index!;
  if (end >= max * 0.4) return t.slice(0, end + 1);
  const head = t.slice(0, max - 1);
  const space = head.lastIndexOf(" ");
  const cut = space >= max * 0.5 ? head.slice(0, space) : head;
  return `${cut.replace(/[\s,;:.\-–—(]+$/, "")}…`;
}

/** Frases que la página ya dice (aviso legal, "no es una predicción"): se sacan del veredicto. */
const DISCLAIMER = /recomendaci[oó]n|asesoramiento|consejo de inversi|no es (una )?predicci[oó]n|no garantiza|rendimientos pasados/i;

function dropDisclaimers(text: string): string {
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !DISCLAIMER.test(s))
    .join(" ")
    .trim();
}

/** Resumen cuando IOL no tiene precios de estos activos en ninguna ventana: no se finge un 0%. */
export function noDataSummary(scenarios: StressScenario[]): string {
  const symbols = [...new Set(scenarios.flatMap((s) => s.impacts.map((i) => i.symbol ?? i.label.replace(/ \(sin datos\)$/, ""))))];
  const what = symbols.length > 3 ? `${symbols.slice(0, 3).join(", ")} y otros` : symbols.join(", ") || "estos activos";
  return clip(`No hay precios de IOL de ${what} en esas fechas: no podemos medir cuánto se habrían movido.`, OUTLOOK_MAX_CHARS);
}

/** Texto sin IA, armado solo con los rangos medidos: el veredicto primero, en una o dos frases. */
export function deterministicSummary(scenarios: StressScenario[], ranges: Pick<StressOutlook, "rows" | "total">): string {
  const t = ranges.total;
  const verdict =
    scenarios.length > 1
      ? `En ${scenarios.length} situaciones parecidas tu cartera se movió entre ${pct(t.min)} y ${pct(t.max)}`
      : `En ${scenarios[0]?.analog.name ?? "una situación parecida"} tu cartera se movió ${pct(t.avg)}`;
  const measured = ranges.rows.filter((r) => r.range.min !== 0 || r.range.max !== 0);
  let exposed = "";
  if (measured.length > 1) {
    const worst = measured.reduce((a, b) => (b.range.avg < a.range.avg ? b : a));
    const best = measured.reduce((a, b) => (b.range.avg > a.range.avg ? b : a));
    const name = (r: (typeof measured)[number]) => r.symbol ?? r.label;
    if (worst.range.avg < 0) exposed = `; lo más golpeado: ${name(worst)} (${pct(worst.range.avg)} prom.)`;
    else if (best.range.avg > 0) exposed = `; lo que más subió: ${name(best)} (${pct(best.range.avg)} prom.)`;
  }
  return clip(`${verdict}${exposed}.`, OUTLOOK_MAX_CHARS);
}

/**
 * Arma el "qué veríamos hoy": rangos medidos y un veredicto corto. El texto lo escribe Claude solo
 * con la tabla medida (no puede inventar números); sin IA o si falla, un texto armado con los rangos.
 * Siempre sale recortado a `OUTLOOK_MAX_CHARS` y sin avisos legales (la página ya los muestra).
 */
export async function buildOutlook(
  headline: string,
  scenarios: StressScenario[],
  web: WebSearchOptions = {},
): Promise<StressOutlook> {
  const ranges = outlookRanges(scenarios);
  // Sin ninguna celda medida no hay números que resumir: ni 0% ni llamada a la IA.
  if (allNoData(scenarios)) return { summary: noDataSummary(scenarios), source: "calculo", ...ranges };
  const fallback: StressOutlook = { summary: deterministicSummary(scenarios, ranges), source: "calculo", ...ranges };
  const table = {
    titular: headline,
    situaciones: scenarios.map((s) => ({
      nombre: s.analog.name,
      fecha: s.analog.date,
      tono: s.analog.tone,
      total: pct(s.total.pct),
      filas: s.impacts.map((i) => ({ fila: i.symbol ?? i.label, movimiento: i.noData ? "sin datos" : pct(i.shockPct) })),
    })),
    rangos: {
      total: { min: pct(ranges.total.min), promedio: pct(ranges.total.avg), max: pct(ranges.total.max) },
      filas: ranges.rows.map((r) => ({ fila: r.symbol ?? r.label, min: pct(r.range.min), promedio: pct(r.range.avg), max: pct(r.range.max) })),
    },
  };
  const prompt = [
    "Sos analista del mercado argentino. Esta tabla tiene movimientos MEDIDOS con precios reales de IOL en situaciones históricas parecidas al titular.",
    JSON.stringify(table),
    `Escribí el veredicto en 1 o 2 frases cortas, como mucho ${OUTLOOK_MAX_CHARS - 20} caracteres en total, en castellano rioplatense y texto plano (sin markdown, JSON ni comillas).`,
    'Empezá por el rango del total y nombrá lo más expuesto. Forma de ejemplo: "En situaciones parecidas tu cartera se movió entre -18.0% y +6.0%; lo más golpeado: NVDA."',
    "Usá SOLO números de la tabla, no inventes otros ni busques en internet. No repitas la tabla, no expliques el método y no agregues avisos legales ni aclaraciones (la página ya los tiene).",
  ].join("\n");
  try {
    const ans = await askWithWebSearch(prompt, { ...web, maxUses: 1, maxTokens: 300, timeoutMs: 30_000 });
    const raw = ans?.text.replace(/\s+/g, " ").trim();
    if (!raw || raw.startsWith("{")) return fallback;
    const text = clip(dropDisclaimers(raw.replace(/^["“]|["”]$/g, "")), OUTLOOK_MAX_CHARS);
    if (text.length < 20) return fallback;
    return { ...fallback, summary: text, source: "ia" };
  } catch {
    return fallback;
  }
}
