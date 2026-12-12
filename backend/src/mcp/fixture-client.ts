import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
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
    const [exact, generic] = key ? candidates : [undefined, candidates[0]];
    if (exact && existsSync(join(this.dir, exact))) return JSON.parse(await readFile(join(this.dir, exact), "utf8")) as T;
    // Precios con fechas: nunca devolver la serie genérica tal cual (es de otro activo y otro período).
    const dated = name === "get_price_history" && typeof args.from_date === "string" && typeof args.to_date === "string";
    if (!dated && generic && existsSync(join(this.dir, generic))) return JSON.parse(await readFile(join(this.dir, generic), "utf8")) as T;
    if (dated) {
      const fromRecorded = await this.priceHistoryInWindow(args);
      if (fromRecorded) return fromRecorded as T;
    }
    throw new Error(
      `No hay fixture para la tool "${name}" con args ${JSON.stringify(args)}. ` +
        `Creá ${candidates.map((c) => join(this.dir, c)).join(" o ")}.`,
    );
  }

  /**
   * `get_price_history` con fechas que no están grabadas exactamente: junta las barras grabadas del
   * mismo activo (mismos argumentos salvo las fechas) que caen dentro de la ventana pedida. Si el activo
   * no tiene grabaciones, prueba la serie genérica, también recortada a la ventana. `null` si no queda nada.
   */
  private async priceHistoryInWindow(args: Record<string, unknown>): Promise<{ bars: Bar[] } | null> {
    const from = String(args.from_date);
    const to = String(args.to_date);
    const rest = argsKey({ ...args, from_date: undefined, to_date: undefined });
    const files = (await readdir(this.dir)).filter((f) => {
      if (!f.startsWith("get_price_history__") || !f.endsWith(".json")) return false;
      const parts = f.slice("get_price_history__".length, -".json".length).split("__");
      return parts.filter((p) => !p.startsWith("from_date=") && !p.startsWith("to_date=")).join("__") === rest;
    });
    const pick = async (names: string[]): Promise<Bar[]> => {
      const byDate = new Map<string, Bar>();
      for (const f of names) {
        const data = JSON.parse(await readFile(join(this.dir, f), "utf8")) as { bars?: Bar[] };
        for (const b of data.bars ?? []) if (b.date >= from && b.date <= to) byDate.set(b.date, b);
      }
      return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    };
    let bars = await pick(files);
    if (bars.length === 0 && existsSync(join(this.dir, "get_price_history.json"))) bars = await pick(["get_price_history.json"]);
    return bars.length > 0 ? { bars } : null;
  }
}

interface Bar {
  date: string;
  [k: string]: unknown;
}
