import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { McpClient } from "./types.js";

/** `backend/fixtures/mcp`, resuelto igual desde `src/` (tsx) que desde `dist/` (node). */
export const DEFAULT_FIXTURES_DIR = fileURLToPath(new URL("../../fixtures/mcp/", import.meta.url));

/**
 * Clave de un fixture para una combinación de argumentos: `clave=valor` ordenados por clave,
 * unidos con `__`, con lo que no sea letra, número, `.`, `_`, `-` o `=` cambiado por `_`.
 * Ej.: `{ symbol: "AL30", market: "BCBA" }` → `market=BCBA__symbol=AL30`.
 */
export function argsKey(args: Record<string, unknown> = {}): string {
  return Object.keys(args)
    .sort()
    .filter((k) => args[k] !== undefined)
    .map((k) => {
      const v = args[k];
      return `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`;
    })
    .join("__")
    .replace(/[^A-Za-z0-9._=-]+/g, "_");
}

/**
 * Responde las tools del MCP leyendo JSON de disco, sin tocar IOL.
 * Busca primero `<tool>__<argsKey>.json` (respuesta para esos argumentos) y si no está,
 * `<tool>.json` (respuesta para cualquier argumento).
 */
export class FixtureMcpClient implements McpClient {
  constructor(private readonly dir: string = DEFAULT_FIXTURES_DIR) {}

  async callTool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const key = argsKey(args);
    const candidates = [...(key ? [`${name}__${key}.json`] : []), `${name}.json`];
    for (const file of candidates) {
      const path = join(this.dir, file);
      if (existsSync(path)) return JSON.parse(await readFile(path, "utf8")) as T;
    }
    throw new Error(
      `No hay fixture para la tool "${name}" con args ${JSON.stringify(args)}. ` +
        `Creá ${candidates.map((c) => join(this.dir, c)).join(" o ")}.`,
    );
  }
}
