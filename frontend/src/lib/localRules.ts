import { parseRules, RULES_STORAGE_KEY, type StandingRule } from "./rules";

/** Reglas guardadas en este navegador (modo mock, o las de antes de que las guardara el backend). */
export function readLocalRules(): StandingRule[] {
  try {
    return parseRules(window.localStorage.getItem(RULES_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function writeLocalRules(rules: StandingRule[]): void {
  try {
    window.localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // Sin persistencia: las reglas igual valen en esta sesión.
  }
}

export function clearLocalRules(): void {
  try {
    window.localStorage.removeItem(RULES_STORAGE_KEY);
  } catch {
    // Nada que borrar.
  }
}
