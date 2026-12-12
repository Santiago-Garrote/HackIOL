import { randomUUID } from "node:crypto";
import { ContainerClient } from "@azure/storage-blob";
import type { NewTraceStep, Trace, TraceKind, TraceLink, TraceLogger, TraceStep } from "./types.js";

/**
 * Lo mínimo que el logger necesita de un container de blobs. `azureBlobContainer` lo
 * implementa con Azure Storage; los tests usan un doble en memoria.
 */
export interface BlobContainer {
  /** `undefined` si el blob no existe. */
  read(name: string): Promise<string | undefined>;
  write(name: string, body: string): Promise<void>;
  list(): Promise<string[]>;
}

/** Container de Azure Blob Storage. Lo crea si no existe, la primera vez que se usa. */
export function azureBlobContainer(connectionString: string, containerName: string): BlobContainer {
  const client = new ContainerClient(connectionString, containerName);
  let ready: Promise<unknown> | undefined;
  const ensure = () => (ready ??= client.createIfNotExists().catch((err) => ((ready = undefined), Promise.reject(err))));

  return {
    async read(name) {
      await ensure();
      try {
        return (await client.getBlobClient(name).downloadToBuffer()).toString("utf8");
      } catch (err) {
        if ((err as { statusCode?: number }).statusCode === 404) return undefined;
        throw err;
      }
    },
    async write(name, body) {
      await ensure();
      await client.getBlockBlobClient(name).upload(body, Buffer.byteLength(body), {
        blobHTTPHeaders: { blobContentType: "application/json" },
      });
    },
    async list() {
      await ensure();
      const names: string[] = [];
      for await (const blob of client.listBlobsFlat()) names.push(blob.name);
      return names;
    },
  };
}

const blobName = (traceId: string) => `${traceId}.json`;

/**
 * Adaptador del TraceLogger sobre blobs (#24): un JSON por traza, `<id>.json`. Sobrevive
 * a reinicios porque no guarda nada en memoria salvo la cola de escrituras.
 */
export class BlobTraceLogger implements TraceLogger {
  /** Escrituras por traza en orden, para que dos `addStep` seguidos no se pisen. */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly container: BlobContainer,
    private readonly clock: () => string = () => new Date().toISOString(),
  ) {}

  async start(kind: TraceKind, opts: { links?: TraceLink[] } = {}): Promise<Trace> {
    const trace: Trace = {
      id: `trace-${randomUUID().slice(0, 8)}`,
      kind,
      createdAt: this.clock(),
      links: [...(opts.links ?? [])],
      steps: [],
    };
    await this.save(trace);
    return trace;
  }

  async addStep(traceId: string, step: NewTraceStep): Promise<TraceStep> {
    const entry = structuredClone({ ...step, at: step.at ?? this.clock() }) as TraceStep;
    await this.update(traceId, (trace) => void trace.steps.push(entry));
    return structuredClone(entry);
  }

  async link(traceId: string, link: TraceLink): Promise<void> {
    await this.update(traceId, (trace) => {
      if (!trace.links.some((l) => l.traceId === link.traceId && l.relation === link.relation)) {
        trace.links.push({ ...link });
      }
    });
  }

  async get(traceId: string): Promise<Trace | undefined> {
    await this.queues.get(traceId);
    const body = await this.container.read(blobName(traceId));
    return body === undefined ? undefined : (JSON.parse(body) as Trace);
  }

  async list(filter: { kind?: TraceKind } = {}): Promise<Trace[]> {
    const names = (await this.container.list()).filter((n) => n.endsWith(".json"));
    const traces = await Promise.all(names.map((n) => this.get(n.slice(0, -".json".length))));
    return traces.filter((t): t is Trace => !!t && (!filter.kind || t.kind === filter.kind));
  }

  /**
   * Guarda la traza entera tal cual. Lo usa también `traces/store.ts` para persistir sus
   * trazas (que tienen `links` como ids sueltos).
   */
  save(trace: { id: string }): Promise<void> {
    const body = JSON.stringify(trace);
    return this.enqueue(trace.id, () => this.container.write(blobName(trace.id), body));
  }

  private update(traceId: string, change: (trace: Trace) => void): Promise<void> {
    return this.enqueue(traceId, async () => {
      const body = await this.container.read(blobName(traceId));
      if (body === undefined) throw new Error(`Trace not found: ${traceId}`);
      const trace = JSON.parse(body) as Trace;
      change(trace);
      await this.container.write(blobName(traceId), JSON.stringify(trace));
    });
  }

  private enqueue(traceId: string, task: () => Promise<void>): Promise<void> {
    const prev = this.queues.get(traceId) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(task);
    const tail = next.catch(() => {});
    this.queues.set(traceId, tail);
    void tail.then(() => {
      if (this.queues.get(traceId) === tail) this.queues.delete(traceId);
    });
    return next;
  }
}
