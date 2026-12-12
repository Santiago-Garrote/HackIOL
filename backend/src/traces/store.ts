import type { Trace, TraceStep, TraceStepKind } from "../contracts.js";
import { newId, now } from "../util.js";

/**
 * Trazas en memoria (#23). Cada flujo abre una con `startTrace` y le agrega pasos con
 * `addStep`; `GET /traces/:id` las devuelve. Se pierden al reiniciar: persistirlas en
 * Azure Storage es trabajo aparte.
 */
const traces = new Map<string, Trace>();

export function startTrace(kind: Trace["kind"], links: string[] = []): Trace {
  const trace: Trace = { id: newId("trace"), kind, createdAt: now(), links, steps: [] };
  traces.set(trace.id, trace);
  return trace;
}

export function addStep(traceId: string, step: TraceStepKind, summary: string, detail?: unknown): void {
  const trace = traces.get(traceId);
  if (!trace) return;
  const entry: TraceStep = { step, at: now(), summary, ...(detail === undefined ? {} : { detail }) };
  trace.steps.push(entry);
}

export function getTrace(id: string): Trace | undefined {
  const trace = traces.get(id);
  return trace && structuredClone(trace);
}
