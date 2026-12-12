import type { Trace, TraceStepKind } from "@/lib/contracts";

/** Los 8 pasos de una traza, en el orden en que pasan (ver PRODUCT.md, "Decision traceability"). */
export const STEP_ORDER: TraceStepKind[] = [
  "trigger",
  "data",
  "reasoning",
  "alternatives",
  "decision",
  "validation",
  "confirmation",
  "outcome",
];

export const STEP_LABEL: Record<TraceStepKind, string> = {
  trigger: "Disparador",
  data: "Datos",
  reasoning: "Razonamiento",
  alternatives: "Alternativas",
  decision: "Decisión",
  validation: "Validación",
  confirmation: "Confirmación",
  outcome: "Resultado",
};

/** Qué cuenta cada paso, para quien no sabe qué es una "traza". */
export const STEP_HINT: Record<TraceStepKind, string> = {
  trigger: "Qué lo empezó",
  data: "Qué le preguntamos a IOL",
  reasoning: "Cómo lo pensamos",
  alternatives: "Qué más miramos",
  decision: "Qué elegimos y por qué",
  validation: "Qué chequeó IOL",
  confirmation: "Quién dijo que sí",
  outcome: "Qué se ejecutó",
};

export const TRACE_KIND_LABEL: Record<Trace["kind"], string> = {
  recommend: "Recomendación",
  stress: "Stress test",
  execute: "Ejecución",
  rule: "Regla permanente",
  module: "Auto inversor",
};

const TZ = "America/Argentina/Buenos_Aires";

/** "14:52:07", en hora de Buenos Aires. */
export const formatTraceTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: TZ });

/** "14:52", en hora de Buenos Aires. */
export const formatTraceShortTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TZ });

/** "12/12/2026", en hora de Buenos Aires. */
export const formatTraceDay = (iso: string) =>
  new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: TZ });

export const traceHref = (id: string) => `/traza/${encodeURIComponent(id)}`;

/** Un paso que la traza no tiene: o no aplica a este tipo de decisión, o todavía no pasó. */
export interface MissingStep {
  state: "no_aplica" | "pendiente";
  note: string;
}

const isBlocked = (trace: Trace) =>
  trace.steps.some(
    (s) => s.step === "validation" && typeof s.detail === "object" && s.detail !== null && (s.detail as { blocked?: unknown }).blocked === true,
  );

/** Por qué falta un paso, en castellano llano (#86: los 8 pasos siempre se ven). */
export function missingStepNote(trace: Trace, kind: TraceStepKind): MissingStep {
  const index = STEP_ORDER.indexOf(kind);
  if (trace.kind === "stress" && index >= STEP_ORDER.indexOf("validation")) {
    return { state: "no_aplica", note: "Un stress test no opera: solo muestra qué pasaría con tu cartera." };
  }
  if (trace.kind === "recommend" && index >= STEP_ORDER.indexOf("confirmation")) {
    return {
      state: "no_aplica",
      note: "El Recomendador no ejecuta nada. Si elegís ejecutar una opción, esto queda en la traza de la operación.",
    };
  }
  if (trace.kind === "rule" && index >= STEP_ORDER.indexOf("confirmation")) {
    return {
      state: "no_aplica",
      note: "La regla solo propone. Si confirmás la operación, eso queda en la traza de la ejecución.",
    };
  }
  if (trace.kind === "module" && index >= STEP_ORDER.indexOf("validation")) {
    return {
      state: "no_aplica",
      note: "El Auto inversor solo propone. Si elegís ejecutar, la validación y tu confirmación quedan en la traza de la operación.",
    };
  }
  if (trace.kind === "execute" && isBlocked(trace) && index > STEP_ORDER.indexOf("validation")) {
    return { state: "no_aplica", note: "La operación se frenó por tu perfil: no hubo nada que confirmar ni ejecutar." };
  }
  if (kind === "data") return { state: "no_aplica", note: "No hizo falta pedirle datos a IOL." };
  if (kind === "alternatives") return { state: "no_aplica", note: "No había otras opciones para comparar." };
  if (kind === "confirmation") return { state: "pendiente", note: "Todavía nadie confirmó la operación." };
  if (kind === "outcome") return { state: "pendiente", note: "Todavía no se ejecutó nada." };
  return { state: "pendiente", note: "Todavía no pasó." };
}

export type TraceRow = { type: "step"; step: Trace["steps"][number] } | { type: "missing"; kind: TraceStepKind; missing: MissingStep };

/**
 * Los pasos en el orden en que pasaron, con un renglón para cada uno de los 8 que falte,
 * ubicado donde le tocaría.
 */
export function traceRows(trace: Trace): TraceRow[] {
  const present = new Set(trace.steps.map((s) => s.step));
  const rows: TraceRow[] = [];
  const pending = STEP_ORDER.filter((k) => !present.has(k));
  const flushUntil = (order: number) => {
    while (pending.length > 0 && STEP_ORDER.indexOf(pending[0]) < order) {
      const kind = pending.shift()!;
      rows.push({ type: "missing", kind, missing: missingStepNote(trace, kind) });
    }
  };
  for (const step of trace.steps) {
    flushUntil(STEP_ORDER.indexOf(step.step));
    rows.push({ type: "step", step });
  }
  flushUntil(STEP_ORDER.length);
  return rows;
}
