import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { connectIolMcp } from './connect.js';
import { McpLoginRequiredError } from './oauth.js';
import type { McpClient } from './types.js';

export type McpErrorKind = 'auth' | 'tool' | 'network';

/** Every failure of LiveMcpClient.callTool is one of these. */
export class McpClientError extends Error {
  constructor(
    readonly kind: McpErrorKind,
    readonly tool: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(`[mcp:${kind}] ${tool}: ${message}`, options);
    this.name = 'McpClientError';
  }
}

/** Sin token no hay datos (no hay fallback): el error dice cómo conseguirlo. */
export const LOGIN_HINT = 'Sin token de IOL no hay datos: conectá tu cuenta de IOL con el botón "Conectar IOL" de arriba (o corré `npm run login` en backend/).';

const RETRIES = 2;
const BACKOFF_MS = [300, 1000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Tools with side effects are never retried: a retry after a lost response could place an order twice. */
const MUTATING_TOOL = /^(place_|subscribe_|redeem_|cancel_|accept_|update_|create_|delete_)/;

function isAuthError(err: unknown): boolean {
  if (err instanceof McpLoginRequiredError || err instanceof UnauthorizedError) return true;
  const name = (err as { name?: string })?.name ?? '';
  return /OAuth|InvalidGrant|InvalidClient|Unauthorized/i.test(name);
}

/** A JSON-RPC error from the server (unknown tool, invalid params): not transient. */
function isProtocolError(err: unknown): boolean {
  return (
    err instanceof McpError &&
    err.code !== ErrorCode.ConnectionClosed &&
    err.code !== ErrorCode.RequestTimeout
  );
}

/** Tool results come as structuredContent or as JSON in the first text block. */
function parseResult(result: Awaited<ReturnType<Client['callTool']>>): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent;
  const content = (result.content ?? []) as Array<{ type: string; text?: string }>;
  const text = content.find((c) => c.type === 'text')?.text;
  if (text === undefined) return content;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function toolErrorMessage(result: Awaited<ReturnType<Client['callTool']>>): string {
  const content = (result.content ?? []) as Array<{ type: string; text?: string }>;
  return content.map((c) => c.text ?? '').join(' ').trim().slice(0, 500) || 'tool returned isError';
}

/**
 * McpClient over the real IOL MCP (Streamable HTTP + OAuth from `npm run login`).
 * One lazy connection, reused; reconnects after a network failure.
 * Network errors are retried twice with backoff; auth and tool errors are not.
 */
export class LiveMcpClient implements McpClient {
  private client?: Promise<Client>;

  constructor(private readonly connect: () => Promise<Client> = () => connectIolMcp()) {}

  private getClient(): Promise<Client> {
    this.client ??= this.connect().catch((err) => {
      this.client = undefined;
      throw err;
    });
    return this.client;
  }

  private async reset(): Promise<void> {
    const c = this.client;
    this.client = undefined;
    await c?.then((cl) => cl.close()).catch(() => {});
  }

  async callTool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      let result: Awaited<ReturnType<Client['callTool']>>;
      try {
        const client = await this.getClient();
        result = await client.callTool({ name, arguments: args });
      } catch (err) {
        if (isAuthError(err)) {
          await this.reset();
          throw new McpClientError('auth', name, `${(err as Error).message} ${LOGIN_HINT}`, { cause: err });
        }
        if (isProtocolError(err)) {
          throw new McpClientError('tool', name, (err as Error).message, { cause: err });
        }
        await this.reset();
        if (attempt < RETRIES && !MUTATING_TOOL.test(name)) {
          await sleep(BACKOFF_MS[attempt]);
          continue;
        }
        throw new McpClientError('network', name, (err as Error)?.message ?? String(err), { cause: err });
      }
      if (result.isError) throw new McpClientError('tool', name, toolErrorMessage(result));
      return parseResult(result) as T;
    }
  }

  /** Abre la conexión ya (OAuth + MCP), sin llamar a ninguna tool. Tira el error tal cual. */
  async connectNow(): Promise<void> {
    await this.getClient();
  }

  async close(): Promise<void> {
    await this.reset();
  }
}
