/**
 * Formas del `detail` de algunos pasos de la traza (#86). El contrato deja `detail`
 * como `unknown`; estas formas son las que la línea de tiempo sabe dibujar. Si el
 * backend manda otra cosa, queda plegada en "Ver datos técnicos".
 */

/** Razonamiento: los pasos que dimos, en castellano llano y en orden. */
export interface ReasoningDetail {
  steps: string[];
}

export type AlternativeVerdict = "elegida" | "descartada" | "posible";

/** Una opción que miramos, con su número y por qué quedó donde quedó. */
export interface AlternativeItem {
  label: string;
  /** El número que la resume: "+$ 18.300 en 30 días", "−47 % en bancos". */
  value?: string;
  verdict: AlternativeVerdict;
  why: string;
}

/** Alternativas: todo lo que comparamos, incluida la elegida. */
export interface AlternativesDetail {
  options: AlternativeItem[];
}

/** Confirmación: quién dijo que sí, cómo y cuándo. */
export interface ConfirmationDetail {
  by: string;
  how: string;
  at: string;
  /** Qué confirmó: "la operación", "la declaración jurada". */
  what?: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function asReasoning(detail: unknown): ReasoningDetail | null {
  if (!isObj(detail) || !Array.isArray(detail.steps)) return null;
  const steps = detail.steps.filter((s): s is string => typeof s === "string");
  return steps.length > 0 ? { steps } : null;
}

export function asAlternatives(detail: unknown): AlternativesDetail | null {
  if (!isObj(detail) || !Array.isArray(detail.options)) return null;
  const options = detail.options.filter(
    (o): o is AlternativeItem =>
      isObj(o) &&
      typeof o.label === "string" &&
      typeof o.why === "string" &&
      (o.verdict === "elegida" || o.verdict === "descartada" || o.verdict === "posible"),
  );
  return options.length > 0 ? { options } : null;
}

export function asConfirmation(detail: unknown): ConfirmationDetail | null {
  if (!isObj(detail) || typeof detail.by !== "string" || typeof detail.how !== "string" || typeof detail.at !== "string") return null;
  return { by: detail.by, how: detail.how, at: detail.at, what: typeof detail.what === "string" ? detail.what : undefined };
}
