import type { Trace, TraceStep, TraceStepKind } from "../contracts.js";
import { newId, now } from "../util.js";
import { kv, persistInBackground } from "../storage/kv.js";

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

const NS = "traces";
/** La misma traza por id, para `GET /traces/:id` sin listar todo. */
const BY_ID = "trace-by-id";
/** Clave ordenable por fecha: listar el KV en orden descendente da la más nueva primero. */
const kvKey = (trace: Trace) => `${trace.createdAt}~${trace.id}`;

function mirror(trace: Trace): void {
  persistInBackground(NS, kvKey(trace), trace);
  persistInBackground(BY_ID, trace.id, trace);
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

/** Las trazas de este proceso, la más nueva primero. */
export function listTraces(): Trace[] {
  return [...traces.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((t) => structuredClone(t));
}

/**
 * `GET /traces`: las de este proceso más las guardadas en el KV (de antes de un reinicio o de
 * otra réplica), sin repetir, la más nueva primero, hasta `limit`.
 */
export async function listAllTraces(limit: number): Promise<Trace[]> {
  const local = listTraces();
  const saved = await kv()
    .list<Trace>(NS, { limit })
    .catch((err) => {
      console.error("[traces] no se pudieron leer las trazas guardadas:", err);
      return [] as Trace[];
    });
  const byId = new Map<string, Trace>();
  for (const t of saved) byId.set(t.id, t);
  for (const t of local) byId.set(t.id, t);
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
}

/** Una traza de este proceso o, si no está, la guardada en el KV. */
export async function findTrace(id: string): Promise<Trace | undefined> {
  const local = getTrace(id);
  if (local) return local;
  return kv()
    .get<Trace>(BY_ID, id)
    .catch(() => undefined);
}

/** Solo tests: olvida las trazas de memoria, como si el proceso reiniciara. */
export function forgetLocalTraces(): void {
  traces.clear();
}
