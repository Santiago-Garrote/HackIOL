import type { ScenarioTone } from "../contracts.js";
import { kv, persistInBackground, type KvStore } from "../storage/kv.js";

/**
 * Crisis pasada que el Stress test repite sobre la cartera o las opciones. No hay catálogo fijo:
 * cada crisis sale de una búsqueda en internet (`discover.ts`) y se guarda acá y en el KV (Azure
 * Blob en producción) para reutilizarla después de un reinicio. Es memoria de búsquedas reales.
 */
export interface Crisis {
  /** Id estable: lo usan las trazas y la IA para reutilizar una crisis ya encontrada. */
  id: string;
  name: string;
  /** Fecha del evento disparador, YYYY-MM-DD. */
  date: string;
  /** Ventana sobre la que se miden los retornos (`get_price_history`), YYYY-MM-DD, inclusive. */
  window: { from: string; to: string };
  /** Qué pasó, en una frase. Se muestra como contexto del análogo. */
  summary: string;
  /** Palabras clave que propuso la IA al encontrarla. */
  tags: string[];
  /** Cómo le fue al mercado argentino: no todas son catástrofes (rally, baja de tasas, acuerdo de deuda). */
  tone?: ScenarioTone;
}

const discovered = new Map<string, Crisis>();
const NS = "crises";
const loaded = new WeakMap<KvStore, Promise<void>>();

export function rememberCrisis(crisis: Crisis): void {
  discovered.set(crisis.id, crisis);
  persistInBackground(NS, crisis.id, crisis);
}

/** Suma a memoria las crisis descubiertas que guardó el KV. Una vez por KV; si falla, reintenta la próxima. */
export function loadDiscoveredCrises(): Promise<void> {
  const store = kv();
  let p = loaded.get(store);
  if (!p) {
    p = store
      .list<Crisis>(NS)
      .then((list) => {
        for (const c of list) if (!discovered.has(c.id)) discovered.set(c.id, c);
      })
      .catch((err) => {
        loaded.delete(store);
        console.error("[crises] no se pudieron leer las crisis guardadas:", err);
      });
    loaded.set(store, p);
  }
  return p;
}

/** Solo tests: olvida las crisis descubiertas de memoria, como si el proceso reiniciara. */
export function forgetLocalCrises(): void {
  discovered.clear();
}

/** Crisis ya encontradas en búsquedas anteriores. */
export function allCrises(): Crisis[] {
  return [...discovered.values()];
}

export function getCrisis(id: string): Crisis | undefined {
  return discovered.get(id);
}
