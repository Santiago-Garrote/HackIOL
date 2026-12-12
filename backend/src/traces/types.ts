/**
 * Contrato de la traza de decisión (#23): los 8 pasos de PRODUCT.md, vínculos entre
 * trazas y la interfaz del logger. Sin dependencias: lo usan los tres módulos.
 */

export const TRACE_STEP_KINDS = [
  "trigger",
  "data",
  "reasoning",
  "alternatives",
  "decision",
  "validation",
  "confirmation",
  "outcome",
] as const;

export type TraceStepKind = (typeof TRACE_STEP_KINDS)[number];

export type TraceKind = "recommend" | "stress" | "execute";

/** Campos comunes de todos los pasos. `summary` es texto llano en castellano. */
interface StepBase<K extends TraceStepKind, D> {
  step: K;
  /** ISO 8601. */
  at: string;
  summary: string;
  detail?: D;
}

/** Una llamada a una tool de IOL: entradas, valores usados y cuándo. */
export interface DataCall {
  tool: string;
  input: unknown;
  output?: unknown;
  at: string;
}

export interface AlternativeEntry {
  id: string;
  label: string;
  numbers?: Record<string, number | string>;
  /** Por qué quedó en ese lugar o se descartó. */
  reason: string;
  chosen?: boolean;
}

export type TraceStep =
  | StepBase<"trigger", { source: "user" | "headline" | "rule"; input: string }>
  | StepBase<"data", { calls: DataCall[] }>
  | StepBase<"reasoning", { steps: string[] }>
  | StepBase<"alternatives", { options: AlternativeEntry[] }>
  | StepBase<"decision", { chosenId?: string; why?: string }>
  | StepBase<"validation", { policy?: { allowed: boolean; reason?: string }; validate?: unknown }>
  | StepBase<"confirmation", { by: string; via: "app" | "one_time_link" }>
  | StepBase<"outcome", { orderId?: string; status?: string }>;

/** Entrada de `addStep`: el logger completa `at` si falta. */
export type NewTraceStep = TraceStep extends infer S
  ? S extends TraceStep
    ? Omit<S, "at"> & { at?: string }
    : never
  : never;

export type TraceLinkRelation = "derived_from" | "led_to";

export interface TraceLink {
  traceId: string;
  relation: TraceLinkRelation;
}

export interface Trace {
  id: string;
  kind: TraceKind;
  createdAt: string;
  /** Trazas relacionadas (headline -> recomendación -> orden ejecutada). */
  links: TraceLink[];
  steps: TraceStep[];
}

/**
 * Lo que usan los módulos para emitir y leer trazas. Es asíncrona para que el
 * adaptador de Azure Storage (#24) la implemente sin cambiar a quienes la llaman.
 */
export interface TraceLogger {
  start(kind: TraceKind, opts?: { links?: TraceLink[] }): Promise<Trace>;
  /** Falla si la traza no existe. */
  addStep(traceId: string, step: NewTraceStep): Promise<TraceStep>;
  link(traceId: string, link: TraceLink): Promise<void>;
  /** `undefined` si no existe. Devuelve una copia. */
  get(traceId: string): Promise<Trace | undefined>;
  list(filter?: { kind?: TraceKind }): Promise<Trace[]>;
}
