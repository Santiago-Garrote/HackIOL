import type { Trace, TraceStep, TraceStepKind } from "../contracts.js";
import { newId, now } from "../util.js";

/**
 * Trazas en memoria (#23). Cada flujo abre una con `startTrace` y le agrega pasos con
 * `addStep`; `GET /traces/:id` las devuelve. Si `createApp` configura `persistTraces`
 * (Azure Storage, #24), cada cambio se copia ahí y sobrevive a un reinicio.
 */
const traces = new Map<string, Trace>();

let persist: ((trace: Trace) => Promise<void>) | undefined;

/** Copia cada traza nueva o modificada a `save`. Sin argumento, deja de copiar. */
export function persistTraces(save?: (trace: Trace) => Promise<void>): void {
  persist = save;
}

function mirror(trace: Trace): void {
  persist?.(structuredClone(trace)).catch((err) => console.error(`[traces] no se pudo guardar ${trace.id}:`, err));
}

export function startTrace(kind: Trace["kind"], links: string[] = []): Trace {
  const trace: Trace = { id: newId("trace"), kind, createdAt: now(), links, steps: [] };
  traces.set(trace.id, trace);
  mirror(trace);
  return trace;
}

export function addStep(traceId: string, step: TraceStepKind, summary: string, detail?: unknown): void {
  const trace = traces.get(traceId);
  if (!trace) return;
  const entry: TraceStep = { step, at: now(), summary, ...(detail === undefined ? {} : { detail }) };
  trace.steps.push(entry);
  mirror(trace);
}

export function getTrace(id: string): Trace | undefined {
  const trace = traces.get(id);
  return trace && structuredClone(trace);
}

/** Las trazas de este proceso, la más nueva primero (`GET /traces`). */
export function listTraces(): Trace[] {
  return [...traces.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((t) => structuredClone(t));
}
