import { randomUUID } from "node:crypto";
import type { NewTraceStep, Trace, TraceKind, TraceLink, TraceLogger, TraceStep } from "./types.js";

/** Adaptador en memoria del TraceLogger. Se pierde al reiniciar (ver #24). */
export class InMemoryTraceLogger implements TraceLogger {
  private readonly traces = new Map<string, Trace>();

  constructor(private readonly clock: () => string = () => new Date().toISOString()) {}

  async start(kind: TraceKind, opts: { links?: TraceLink[] } = {}): Promise<Trace> {
    const trace: Trace = {
      id: `trace-${randomUUID().slice(0, 8)}`,
      kind,
      createdAt: this.clock(),
      links: [...(opts.links ?? [])],
      steps: [],
    };
    this.traces.set(trace.id, trace);
    return structuredClone(trace);
  }

  async addStep(traceId: string, step: NewTraceStep): Promise<TraceStep> {
    const trace = this.must(traceId);
    const entry = structuredClone({ ...step, at: step.at ?? this.clock() }) as TraceStep;
    trace.steps.push(entry);
    return structuredClone(entry);
  }

  async link(traceId: string, link: TraceLink): Promise<void> {
    const trace = this.must(traceId);
    if (!trace.links.some((l) => l.traceId === link.traceId && l.relation === link.relation)) {
      trace.links.push({ ...link });
    }
  }

  async get(traceId: string): Promise<Trace | undefined> {
    const trace = this.traces.get(traceId);
    return trace && structuredClone(trace);
  }

  async list(filter: { kind?: TraceKind } = {}): Promise<Trace[]> {
    return [...this.traces.values()]
      .filter((t) => !filter.kind || t.kind === filter.kind)
      .map((t) => structuredClone(t));
  }

  private must(traceId: string): Trace {
    const trace = this.traces.get(traceId);
    if (!trace) throw new Error(`Trace not found: ${traceId}`);
    return trace;
  }
}
