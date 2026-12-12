/**
 * Pregunta a Claude con la herramienta de búsqueda web de Anthropic (server tool `web_search`).
 * Se usa para reemplazar datos fijos (catálogo de crisis, reglas de impuestos, sectores) por
 * información buscada en internet. Sin key devuelve `null` (o usa `claude -p` en desarrollo) y si la
 * API falla tira error: cada llamador decide qué hacer (en general, marcar el dato como "sin datos").
 *
 * Sin dependencias: `fetch` directo a la Messages API. En tests se pasa `fetchImpl`.
 */
import { askClaudeCli, claudeCliEnabled } from "./claude-cli.js";

export interface WebCitation {
  url: string;
  title?: string;
}

export interface WebAnswer {
  /** Texto final del modelo (concatenación de los bloques de texto). */
  text: string;
  /** Fuentes que el modelo citó. */
  citations: WebCitation[];
}

export interface WebSearchOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  model?: string;
  /** Máximo de búsquedas por pregunta. */
  maxUses?: number;
  maxTokens?: number;
  timeoutMs?: number;
  system?: string;
}

/** Modelo por defecto; se cambia con `WEB_SEARCH_MODEL` (o `opts.model`). */
export const WEB_SEARCH_MODEL = process.env.WEB_SEARCH_MODEL || "claude-sonnet-5-5";

/** `null` si no hay API key: el llamador usa su fallback local. Tira error si la API falla. */
export async function askWithWebSearch(prompt: string, opts: WebSearchOptions = {}): Promise<WebAnswer | null> {
  const apiKey = opts.apiKey ?? process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    if (!opts.fetchImpl && claudeCliEnabled()) return askViaCli(prompt, opts);
    return null;
  }
  const doFetch = opts.fetchImpl ?? fetch;
  const res = await doFetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: opts.model ?? WEB_SEARCH_MODEL,
      max_tokens: opts.maxTokens ?? 1500,
      ...(opts.system ? { system: opts.system } : {}),
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: opts.maxUses ?? 3 }],
      messages: [{ role: "user", content: prompt }],
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
  const body = (await res.json()) as { content?: Array<{ type: string; text?: string; citations?: Array<{ url?: string; title?: string }> }> };
  const blocks = body.content ?? [];
  const text = blocks.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  const seen = new Set<string>();
  const citations: WebCitation[] = [];
  for (const b of blocks) {
    for (const c of b.citations ?? []) {
      if (c.url && !seen.has(c.url)) {
        seen.add(c.url);
        citations.push({ url: c.url, ...(c.title ? { title: c.title } : {}) });
      }
    }
  }
  return { text, citations };
}

/** Modo local (`CLAUDE_CLI=1`): Claude Code con WebSearch. Las fuentes salen de las URLs del texto. */
async function askViaCli(prompt: string, opts: WebSearchOptions): Promise<WebAnswer> {
  const text = await askClaudeCli(prompt, {
    webSearch: true,
    model: opts.model ?? WEB_SEARCH_MODEL,
    system: opts.system,
    timeoutMs: opts.timeoutMs,
  });
  if (text === null) throw new Error("Claude Code (CLAUDE_CLI) no respondió");
  const urls = [...new Set(text.match(/https?:\/\/[^\s"')\]>]+/g) ?? [])];
  return { text, citations: urls.map((url) => ({ url })) };
}

/** Saca el primer objeto JSON de un texto (tolera ```json … ``` y texto alrededor). */
export function extractJson<T = unknown>(text: string): T | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
