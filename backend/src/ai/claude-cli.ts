/**
 * Modo solo para desarrollo local: sin `ANTHROPIC_API_KEY`, y con `CLAUDE_CLI=1`, las piezas de IA
 * le preguntan a Claude Code ya logueado en la máquina (`claude -p`) en lugar de a la Messages API.
 *
 * Es para que una persona pruebe la app en su propia máquina con su propia sesión de Claude Code.
 * Nunca se activa con `NODE_ENV=production` ni en el contenedor: ahí va una API key.
 */
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";

export interface CliOptions {
  model?: string;
  /** Habilita la herramienta WebSearch de Claude Code (única herramienta disponible). */
  webSearch?: boolean;
  system?: string;
  timeoutMs?: number;
}

export function claudeCliEnabled(): boolean {
  return (
    process.env.CLAUDE_CLI === "1" &&
    process.env.NODE_ENV !== "production" &&
    !process.env.ANTHROPIC_API_KEY
  );
}

/** Texto final de Claude, o `null` si el CLI falla o no está. Nunca tira. */
export function askClaudeCli(prompt: string, opts: CliOptions = {}): Promise<string | null> {
  const bin = process.env.CLAUDE_CLI_BIN || "claude";
  const tools = opts.webSearch ? "WebSearch" : "";
  const args = [
    "-p",
    "--output-format",
    "json",
    "--no-session-persistence",
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--tools",
    tools,
    ...(opts.webSearch ? ["--allowedTools", "WebSearch"] : []),
    ...(opts.model ? ["--model", opts.model] : []),
    ...(opts.system ? ["--system-prompt", opts.system] : []),
    prompt,
  ];
  const timeout = Math.max(opts.timeoutMs ?? 0, Number(process.env.CLAUDE_CLI_TIMEOUT_MS) || 120_000);
  // Sin la key en el entorno del hijo: que use el login local, no una key vacía o "unset".
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  return new Promise((resolve) => {
    execFile(bin, args, { cwd: tmpdir(), env, timeout, maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve(null);
      try {
        const out = JSON.parse(stdout) as { result?: unknown; is_error?: boolean };
        resolve(!out.is_error && typeof out.result === "string" ? out.result : null);
      } catch {
        resolve(null);
      }
    });
  });
}
