// STUB: lo reemplaza #51
import { CRISES, type Crisis } from "./crises.js";

export interface Classification {
  crisis: Crisis | null;
  reason: string;
  method: "ia" | "palabras-clave";
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Stub sin IA: elige la crisis del catálogo con más `tags` presentes en el titular.
 * La versión real (#51) clasifica con IA y cae a palabras clave si no hay API key.
 */
export async function classifyHeadline(
  headline: string,
  _opts?: { apiKey?: string; fetchImpl?: typeof fetch },
): Promise<Classification> {
  const text = norm(headline);
  let best: { crisis: Crisis; hits: string[] } | null = null;
  for (const crisis of CRISES) {
    const hits = crisis.tags.filter((t) => text.includes(norm(t)));
    if (hits.length && (!best || hits.length > best.hits.length)) best = { crisis, hits };
  }
  if (!best) return { crisis: null, reason: "Ninguna palabra clave del catálogo aparece en el titular", method: "palabras-clave" };
  return {
    crisis: best.crisis,
    reason: `El titular menciona ${best.hits.map((h) => `"${h}"`).join(", ")}, como ${best.crisis.name}`,
    method: "palabras-clave",
  };
}
