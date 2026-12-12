import { kv, persistInBackground, type KvStore } from "../storage/kv.js";

/** Catálogo de crisis pasadas que el Stress test puede repetir sobre las opciones. */
export interface Crisis {
  /** Id estable: lo usan el clasificador de titulares y las trazas. */
  id: string;
  name: string;
  /** Fecha del evento disparador, YYYY-MM-DD. */
  date: string;
  /** Ventana sobre la que se miden los retornos (`get_price_history`), YYYY-MM-DD, inclusive. */
  window: { from: string; to: string };
  /** Qué pasó, en una frase. Se muestra como contexto del análogo. */
  summary: string;
  /** Palabras clave que ayudan a la IA a emparejar un titular con la crisis. */
  tags: string[];
}

export const CRISES: readonly Crisis[] = [
  {
    id: "cepo-2015",
    name: "Salida del cepo 2015",
    date: "2015-12-17",
    window: { from: "2015-12-14", to: "2016-01-15" },
    summary: "El nuevo gobierno levanta los controles cambiarios y el peso se devalúa de golpe.",
    tags: ["cepo", "devaluación", "cambio de gobierno", "liberación cambiaria", "dólar"],
  },
  {
    id: "corrida-2018",
    name: "Corrida cambiaria 2018",
    date: "2018-04-27",
    window: { from: "2018-04-26", to: "2018-09-28" },
    summary: "Suba de tasas en EE.UU. y salida de capitales: el peso se duplica contra el dólar y el gobierno recurre al FMI.",
    tags: ["corrida", "FMI", "suba de tasas", "emergentes", "devaluación", "riesgo país"],
  },
  {
    id: "paso-2019",
    name: "PASO 2019",
    date: "2019-08-11",
    window: { from: "2019-08-09", to: "2019-08-30" },
    summary: "Resultado electoral que sorprende al mercado: caen acciones y bonos, sube el dólar y llega el reperfilamiento de la deuda.",
    tags: ["elecciones", "PASO", "sorpresa electoral", "reperfilamiento", "cepo", "riesgo país"],
  },
  {
    id: "elecciones-2021",
    name: "Elecciones legislativas 2021",
    date: "2021-09-12",
    window: { from: "2021-09-10", to: "2021-11-19" },
    summary: "PASO y elecciones generales de medio término con derrota oficialista: el mercado se mueve entre ambas fechas.",
    tags: ["elecciones", "legislativas", "medio término", "PASO", "derrota oficialista", "mercado"],
  },
  {
    id: "paso-2023",
    name: "PASO 2023",
    date: "2023-08-13",
    window: { from: "2023-08-11", to: "2023-08-31" },
    summary: "Gana un candidato outsider en las primarias: devaluación oficial del 22% y suba de tasas al día siguiente.",
    tags: ["elecciones", "PASO", "outsider", "Milei", "devaluación", "suba de tasas", "sorpresa electoral"],
  },
  {
    id: "devaluacion-2023",
    name: "Devaluación de diciembre 2023",
    date: "2023-12-12",
    window: { from: "2023-12-08", to: "2023-12-29" },
    summary: "El nuevo gobierno devalúa el peso oficial más del 50% y lanza un ajuste fiscal.",
    tags: ["devaluación", "ajuste fiscal", "cambio de gobierno", "shock", "dólar oficial"],
  },
];

/**
 * El catálogo fijo es la semilla. Las crisis que se descubren buscando en internet
 * (`discover.ts`) se suman acá y se copian al KV (Azure Blob en producción), así siguen
 * disponibles después de un reinicio. `loadDiscoveredCrises` las trae de vuelta.
 */
const discovered = new Map<string, Crisis>();
const NS = "crises";
const loaded = new WeakMap<KvStore, Promise<void>>();

export function rememberCrisis(crisis: Crisis): void {
  if (CRISES.some((c) => c.id === crisis.id)) return;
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
        for (const c of list) if (!discovered.has(c.id) && !CRISES.some((k) => k.id === c.id)) discovered.set(c.id, c);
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

/** Catálogo fijo + crisis descubiertas en internet. */
export function allCrises(): Crisis[] {
  return [...CRISES, ...discovered.values()];
}

export function getCrisis(id: string): Crisis | undefined {
  return CRISES.find((c) => c.id === id) ?? discovered.get(id);
}
