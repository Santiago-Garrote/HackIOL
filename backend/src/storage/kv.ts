import { azureBlobContainer, type BlobContainer } from "../traces/blob-logger.js";

/**
 * Estado que tiene que sobrevivir a un reinicio del contenedor (Azure Container Apps
 * reinicia y escala): opciones recomendadas, crisis descubiertas, reglas, listado de trazas.
 * Clave/valor por espacio de nombres (`ns`). Los valores son JSON.
 */
export interface KvStore {
  /** `undefined` si no existe. */
  get<T>(ns: string, key: string): Promise<T | undefined>;
  put(ns: string, key: string, value: unknown): Promise<void>;
  /** Valores del espacio de nombres, en orden de clave descendente (claves con fecha: más nuevo primero). */
  list<T>(ns: string, opts?: { limit?: number }): Promise<T[]>;
}

/** En memoria: default local y en tests. Guarda copias para que nadie mute lo guardado. */
export class MemoryKvStore implements KvStore {
  private readonly data = new Map<string, Map<string, string>>();

  async get<T>(ns: string, key: string): Promise<T | undefined> {
    const raw = this.data.get(ns)?.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as T);
  }

  async put(ns: string, key: string, value: unknown): Promise<void> {
    let bucket = this.data.get(ns);
    if (!bucket) this.data.set(ns, (bucket = new Map()));
    bucket.set(key, JSON.stringify(value));
  }

  async list<T>(ns: string, { limit }: { limit?: number } = {}): Promise<T[]> {
    const bucket = this.data.get(ns);
    if (!bucket) return [];
    const keys = [...bucket.keys()].sort().reverse().slice(0, limit);
    return keys.map((k) => JSON.parse(bucket.get(k)!) as T);
  }
}

const SEP = "/";
const safe = (s: string) => encodeURIComponent(s);
const blobName = (ns: string, key: string) => `${safe(ns)}${SEP}${safe(key)}.json`;

/** Un blob JSON por clave, `<ns>/<key>.json`, en el container `STATE_CONTAINER` (default `state`). */
export class BlobKvStore implements KvStore {
  constructor(private readonly container: BlobContainer) {}

  async get<T>(ns: string, key: string): Promise<T | undefined> {
    const body = await this.container.read(blobName(ns, key));
    return body === undefined ? undefined : (JSON.parse(body) as T);
  }

  async put(ns: string, key: string, value: unknown): Promise<void> {
    await this.container.write(blobName(ns, key), JSON.stringify(value));
  }

  async list<T>(ns: string, { limit }: { limit?: number } = {}): Promise<T[]> {
    const prefix = `${safe(ns)}${SEP}`;
    const names = (await this.container.list())
      .filter((n) => n.startsWith(prefix) && n.endsWith(".json"))
      .sort()
      .reverse()
      .slice(0, limit);
    const values = await Promise.all(names.map((n) => this.container.read(n)));
    return values.filter((v): v is string => v !== undefined).map((v) => JSON.parse(v) as T);
  }
}

export type StateStoreConfig = { kind: "memory" } | { kind: "azure"; connectionString: string; container: string };

export function createKvStore(store: StateStoreConfig): KvStore {
  if (store.kind === "azure") return new BlobKvStore(azureBlobContainer(store.connectionString, store.container));
  return new MemoryKvStore();
}

/**
 * El KV que usan los stores de módulo (`recommender/store.ts`, `stress/crises.ts`,
 * `traces/store.ts`). `createApp` lo configura; sin configurar, uno en memoria.
 */
let current: KvStore = new MemoryKvStore();

export function useKv(kv: KvStore): void {
  current = kv;
}

export function kv(): KvStore {
  return current;
}

const pending = new Map<string, Promise<void>>();

/**
 * Escribe sin bloquear la respuesta; si falla, lo deja en el log y sigue (lo de memoria vale
 * igual). Las escrituras a la misma clave van en orden, para que una vieja no pise a una nueva.
 */
export function persistInBackground(ns: string, key: string, value: unknown): Promise<void> {
  const id = `${ns}/${key}`;
  const store = current;
  const body = structuredClone(value);
  const next = (pending.get(id) ?? Promise.resolve())
    .then(() => store.put(ns, key, body))
    .catch((err) => console.error(`[state] no se pudo guardar ${id}:`, err));
  pending.set(id, next);
  void next.then(() => {
    if (pending.get(id) === next) pending.delete(id);
  });
  return next;
}

/** Espera a que terminen las escrituras en curso (tests y apagado ordenado). */
export async function flushPersists(): Promise<void> {
  await Promise.all([...pending.values()]);
}
