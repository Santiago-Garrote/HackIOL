/** Lo único que el resto del backend sabe del MCP de IOL. */
export interface McpClient { callTool<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T>; }
