import type { Option } from "../contracts.js";

/**
 * Opciones que devolvió el Recomendador, por id, para que `POST /stress` con `optionIds`
 * (#53) las encuentre. En memoria: se pierden al reiniciar, igual que las trazas sin Azure.
 */
const options = new Map<string, Option>();

export function rememberOptions(list: Option[]): void {
  for (const o of list) options.set(o.id, o);
}

export function getRememberedOption(id: string): Option | undefined {
  return options.get(id);
}
