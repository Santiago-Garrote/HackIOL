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
