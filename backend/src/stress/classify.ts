/**
 * Clasificador de titulares (#51): mapea un titular a una crisis del catálogo, o a ninguna.
 * La IA solo clasifica; los números del Stress test salen de `get_price_history`.
 * Con ANTHROPIC_API_KEY usa Claude; sin key, o si la llamada falla, usa palabras clave.
 */
import { allCrises, getCrisis, type Crisis } from "./crises.js";
import { askClaudeCli, claudeCliEnabled } from "../ai/claude-cli.js";

export interface Classification {
  crisis: Crisis | null;
  reason: string;
  method: "ia" | "palabras-clave";
}

const API_URL = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-haiku-5-5";
const TIMEOUT_MS = 10_000;
const NO_MATCH = "Ningún caso del catálogo se parece a este titular";
/** Puntaje mínimo para aceptar un análogo: una frase de dos palabras o dos palabras sueltas. */
const MIN_SCORE = 2;

export async function classifyHeadline(
  headline: string,
  opts?: { apiKey?: string; fetchImpl?: typeof fetch },
): Promise<Classification> {
  const apiKey = opts?.apiKey ?? process.env.ANTHROPIC_API_KEY;
  if (apiKey) {
    const viaAi = await classifyWithAi(headline, apiKey, opts?.fetchImpl ?? fetch);
    if (viaAi) return viaAi;
  } else if (!opts?.fetchImpl && claudeCliEnabled()) {
    // Modo local: Claude Code logueado en la máquina (ver ai/claude-cli.ts).
    const text = await askClaudeCli(buildPrompt(headline), { model: MODEL, timeoutMs: 60_000 });
    const viaCli = text ? parseClassification(text) : null;
    if (viaCli) return viaCli;
  }
  return classifyByKeywords(headline);
}

// ---------- IA ----------

function buildPrompt(headline: string): string {
  const catalog = allCrises().map((c) => ({ id: c.id, name: c.name, summary: c.summary, tags: c.tags }));
  return [
    "Sos un analista del mercado argentino. Tenés este catálogo de crisis pasadas:",
    JSON.stringify(catalog, null, 2),
    "",
    `Titular: "${headline}"`,
    "",
    "Elegí la crisis del catálogo que más se parece al escenario del titular, o ninguna si no hay un precedente razonable.",
    'Respondé SOLO con JSON, sin texto extra: {"id": "<id del catálogo>" | null, "reason": "<una frase en castellano rioplatense>"}',
  ].join("\n");
}

/** Devuelve null si la llamada falla de cualquier forma: el caller cae a palabras clave. */
async function classifyWithAi(
  headline: string,
  apiKey: string,
  fetchImpl: typeof fetch,
): Promise<Classification | null> {
  try {
    const res = await fetchImpl(API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 300,
        messages: [{ role: "user", content: buildPrompt(headline) }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { content?: { type?: string; text?: string }[] };
    const text = data.content?.find((b) => b.type === "text")?.text;
    return text ? parseClassification(text) : null;
  } catch {
    return null;
  }
}

/** Lee el JSON `{id, reason}` del modelo. `null` si no se puede leer. */
function parseClassification(text: string): Classification | null {
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const parsed = JSON.parse(text.slice(start, end + 1)) as { id?: unknown; reason?: unknown };
    const crisis = typeof parsed.id === "string" ? (getCrisis(parsed.id) ?? null) : null;
    const modelReason = typeof parsed.reason === "string" ? parsed.reason.trim() : "";
    let reason: string;
    if (crisis) reason = modelReason || `La IA lo asocia con ${crisis.name}.`;
    else if (parsed.id === null) reason = modelReason || NO_MATCH;
    else reason = NO_MATCH; // id inventado: no usamos su explicación.
    return { crisis, reason, method: "ia" };
  } catch {
    return null;
  }
}

// ---------- Palabras clave ----------

/** Frases extra por crisis, ya normalizadas (minúsculas, sin tildes). */
const SYNONYMS: Record<string, string[]> = {
  "cepo-2015": [
    "levantan el cepo",
    "levanta el cepo",
    "levantar el cepo",
    "fin del cepo",
    "salida del cepo",
    "cepo cambiario",
    "unificacion cambiaria",
  ],
  "corrida-2018": ["corrida cambiaria", "fuga de capitales", "salida de capitales", "vuelta al fmi", "prestamo del fmi"],
  "paso-2019": [
    "dolar salta",
    "salta el dolar",
    "dolar se dispara",
    "reperfilan",
    "reperfilamiento",
    "reperfilar",
    "caen acciones",
    "derrumbe",
  ],
  "elecciones-2021": ["derrota oficialista", "derrota del oficialismo", "elecciones de medio termino", "legislativas"],
  "paso-2023": ["dolar salta", "salta el dolar", "dolar se dispara", "milei", "outsider", "primarias", "devalua"],
  "devaluacion-2023": ["devalua", "devaluacion del peso", "ajuste fiscal", "motosierra", "dolar oficial", "salto del oficial"],
};

const STOPWORDS = new Set(["de", "del", "la", "el", "los", "las", "y", "en", "a", "al", "por", "con", "para", "tras", "salida"]);

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function keywordsFor(c: Crisis): Set<string> {
  const name = normalize(c.name);
  const nameTokens = name.split(" ").filter((w) => w && !STOPWORDS.has(w));
  return new Set(
    [...c.tags.map(normalize), name, ...nameTokens, ...(SYNONYMS[c.id] ?? []).map(normalize)].filter(Boolean),
  );
}

function classifyByKeywords(headline: string): Classification {
  const text = ` ${normalize(headline)} `;
  let best: { crisis: Crisis; score: number; matched: string[] } | null = null;
  for (const crisis of allCrises()) {
    const matched = [...keywordsFor(crisis)].filter((k) => text.includes(` ${k} `));
    // Una frase pesa tantas palabras como tenga: "corrida cambiaria" vale más que "dolar".
    const score = matched.reduce((sum, k) => sum + k.split(" ").length, 0);
    // Empate: gana la más reciente.
    if (!best || score > best.score || (score === best.score && crisis.date > best.crisis.date)) {
      best = { crisis, score, matched };
    }
  }
  if (!best || best.score < MIN_SCORE) {
    return { crisis: null, reason: NO_MATCH, method: "palabras-clave" };
  }
  const words = best.matched.map((k) => `"${k}"`).join(", ");
  return {
    crisis: best.crisis,
    reason: `El titular coincide con ${best.crisis.name} por las palabras ${words}.`,
    method: "palabras-clave",
  };
}
