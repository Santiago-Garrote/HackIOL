import { parseRules, RULES_STORAGE_KEY, type StandingRule } from "./rules";

/** Reglas guardadas en este navegador antes de que las guardara el backend (se migran una vez). */
export function readLocalRules(): StandingRule[] {
  try {
    return parseRules(window.localStorage.getItem(RULES_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function clearLocalRules(): void {
  try {
    window.localStorage.removeItem(RULES_STORAGE_KEY);
  } catch {
    // Nada que borrar.
  }
}
