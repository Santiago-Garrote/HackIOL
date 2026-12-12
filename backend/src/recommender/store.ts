import type { Option } from "../contracts.js";
import { kv, persistInBackground } from "../storage/kv.js";

/**
 * Opciones que devolvió el Recomendador, por id, para que `POST /stress` con `optionIds`
 * (#53) las encuentre. En memoria para leer rápido y copiadas al KV (Azure Blob en
 * producción), así sobreviven a un reinicio del contenedor. Valen 24 h.
 */
export const OPTION_TTL_MS = 24 * 60 * 60 * 1000;
const NS = "options";

interface Saved {
  option: Option;
  savedAt: number;
}

const options = new Map<string, Saved>();

export function rememberOptions(list: Option[], now = Date.now()): void {
  for (const option of list) {
    const saved: Saved = { option, savedAt: now };
    options.set(option.id, saved);
    persistInBackground(NS, option.id, saved);
  }
}

/** La opción recordada, de este proceso o del KV; `undefined` si no existe o venció. */
export async function getRememberedOption(id: string, now = Date.now()): Promise<Option | undefined> {
  const saved = options.get(id) ?? (await kv().get<Saved>(NS, id));
  if (!saved || now - saved.savedAt > OPTION_TTL_MS) {
    options.delete(id);
    return undefined;
  }
  options.set(id, saved);
  return saved.option;
}

/** Solo tests: olvida lo de memoria, como si el proceso reiniciara. */
export function forgetLocalOptions(): void {
  options.clear();
}
