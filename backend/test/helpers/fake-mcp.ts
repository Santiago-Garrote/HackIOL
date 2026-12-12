import type { McpClient } from "../../src/mcp/types.js";

export type FakeMcpHandler = (args: Record<string, unknown>) => unknown;

/**
 * MCP falso para tests: cada tool responde con su handler (puede ser async).
 * Una tool sin handler tira error, así el test no pasa con datos inventados.
 */
export function fakeMcp(handlers: Record<string, FakeMcpHandler>): McpClient & { calls: { name: string; args: Record<string, unknown> }[] } {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  return {
    calls,
    async callTool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      calls.push({ name, args });
      const handler = handlers[name];
      if (!handler) throw new Error(`fakeMcp: tool "${name}" sin handler en el test`);
      return (await handler(args)) as T;
    },
  };
}
