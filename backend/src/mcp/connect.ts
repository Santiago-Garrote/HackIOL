/** Opens an authenticated MCP session to IOL using the stored OAuth state (headless). */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ensureFreshTokens, IolOAuthProvider, MCP_SERVER_URL } from './oauth.js';

export const MCP_CLIENT_INFO = { name: 'hackiol-backend', version: '0.1.0' };

export async function connectIolMcp(provider: IolOAuthProvider = new IolOAuthProvider()): Promise<Client> {
  await ensureFreshTokens(provider);
  const client = new Client(MCP_CLIENT_INFO);
  const transport = new StreamableHTTPClientTransport(new URL(MCP_SERVER_URL), { authProvider: provider });
  await client.connect(transport);
  return client;
}
