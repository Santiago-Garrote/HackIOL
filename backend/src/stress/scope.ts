import type { StressScope } from "../contracts.js";
import type { StressTarget } from "./apply.js";
import type { MentionedHolding, ScopeProposal } from "./discover.js";
import { ASSET_CLASSES, type AssetClass } from "./proxies.js";

export interface ResolvedScope {
  scope: StressScope;
  /** Objetivos que se estresan, en el orden original. */
  targets: StressTarget[];
  /** Filas que quedaron afuera (etiquetas), para la traza. */
  excluded: string[];
  /** Lo que propuso la IA y no existe en la cartera: se ignora. */
  ignored: { assetClasses: string[]; symbols: string[] };
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

/**
 * Valida el alcance que propuso la IA contra las filas reales: clases desconocidas y símbolos que
 * no están se ignoran; sin filtro, o si el filtro deja 0 filas, se estresa todo (y se dice por qué).
 */
export function resolveScope(proposal: ScopeProposal | undefined, targets: StressTarget[], fallbackReason: string): ResolvedScope {
  const all = (reason: string, ignored: ResolvedScope["ignored"] = { assetClasses: [], symbols: [] }): ResolvedScope => ({
    scope: { kind: "todo", assetClasses: [], symbols: [], reason, excluded: 0 },
    targets,
    excluded: [],
    ignored,
  });
  if (!proposal) return all(fallbackReason);

  const reason = str(proposal.reason);
  const rawClasses = list(proposal.assetClasses).map((c) => c.toLowerCase());
  const rawSymbols = list(proposal.symbols).map((s) => s.toUpperCase());
  const present = new Set(targets.map((t) => t.symbol?.toUpperCase()).filter(Boolean));
  const classes = [...new Set(rawClasses.filter((c): c is AssetClass => ASSET_CLASSES.includes(c as AssetClass)))];
  const symbols = [...new Set(rawSymbols.filter((s) => present.has(s)))];
  const ignored = {
    assetClasses: rawClasses.filter((c) => !ASSET_CLASSES.includes(c as AssetClass)),
    symbols: rawSymbols.filter((s) => !present.has(s)),
  };

  if (!classes.length && !symbols.length) {
    if (rawClasses.length || rawSymbols.length)
      return all(`El titular apunta a ${[...rawClasses, ...rawSymbols].join(", ")}, pero no hay nada de eso acá: se estresa todo`, ignored);
    return all(reason || fallbackReason, ignored);
  }

  const inScope = (t: StressTarget) =>
    (t.assetClass !== undefined && classes.includes(t.assetClass)) || (t.symbol !== undefined && symbols.includes(t.symbol.toUpperCase()));
  const included = targets.filter(inScope);
  if (!included.length)
    return all(`El titular apunta a ${[...classes, ...symbols].join(", ")}, pero no hay filas de eso: se estresa todo`, ignored);
  if (included.length === targets.length) return all(reason || "El titular toca todas las filas", ignored);

  const excluded = targets.filter((t) => !inScope(t)).map((t) => t.label);
  return {
    scope: {
      kind: "parcial",
      assetClasses: classes,
      symbols,
      reason: reason || `El titular toca solo ${[...classes, ...symbols].join(", ")}`,
      excluded: excluded.length,
    },
    targets: included,
    excluded,
    ignored,
  };
}

/** Valor de la cartera hipotética si el usuario no tiene cartera real (o vale 0). */
export const HYPOTHETICAL_VALUE = 1_000_000;

const fmtArs = (n: number) => `AR$ ${Math.round(n).toLocaleString("es-AR")}`;

/**
 * El usuario dijo qué tiene ("tengo todo en Nvidia y TSMC"): se reemplazan las filas por una
 * cartera hipotética de esos activos, en partes iguales, que suma lo mismo que su cartera real (o
 * `HYPOTHETICAL_VALUE` si no tiene). `USD` = dólares (se mide con el dólar MEP); `PESOS` = plazo fijo.
 */
export function mentionedScope(mentioned: MentionedHolding[], realValue: number): ResolvedScope & { total: number } {
  const total = realValue > 0 ? realValue : HYPOTHETICAL_VALUE;
  const each = Math.round((total / mentioned.length) * 100) / 100;
  const targets: StressTarget[] = mentioned.map((m) => {
    if (m.symbol === "USD") return { label: m.label, symbol: "USD", value: each, dollar: true };
    if (m.symbol === "PESOS") return { label: m.label, assetClass: "pesos", value: each };
    return { label: m.label === m.symbol ? m.symbol : `${m.label} (${m.symbol})`, symbol: m.symbol, assetClass: m.assetClass, value: each };
  });
  const symbols = mentioned.map((m) => m.symbol);
  const base = realValue > 0 ? "el valor de tu cartera real" : "un monto de ejemplo";
  return {
    scope: {
      kind: "mencionada",
      assetClasses: [...new Set(mentioned.map((m) => m.assetClass))],
      symbols,
      mentioned: mentioned.map((m) => ({ label: m.label, symbol: m.symbol, assetClass: m.assetClass })),
      reason: `Usamos la cartera que mencionaste (${symbols.join(", ")}), hipotética: ${fmtArs(total)} (${base}) repartido en partes iguales`,
      excluded: 0,
    },
    targets,
    excluded: [],
    ignored: { assetClasses: [], symbols: [] },
    total,
  };
}
