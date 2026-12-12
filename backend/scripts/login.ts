/**
 * One-time interactive OAuth login to the IOL MCP.
 *   npm run login
 * Opens the IOL consent page in the browser; a person signs in there. The
 * resulting tokens go to the TokenStore (see src/mcp/token-store.ts).
 * Never prints tokens, codes or the callback URL.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { IolOAuthProvider, MCP_SERVER_URL, OAUTH_CALLBACK_PORT } from '../src/mcp/oauth.js';
import { MCP_CLIENT_INFO } from '../src/mcp/connect.js';
import { defaultTokenFile } from '../src/mcp/token-store.js';

const TIMEOUT_MS = 15 * 60_000;

function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['rundll32', ['url.dll,FileProtocolHandler', url]] // no cmd.exe re-parsing of '&'
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

function waitForCallback(expectedState: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://localhost:${OAUTH_CALLBACK_PORT}`);
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      const state = url.searchParams.get('state');
      const done = (status: number, msg: string, result: Error | string) => {
        res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }).end(msg);
        clearTimeout(timer);
        server.close();
        result instanceof Error ? reject(result) : resolve(result);
      };
      if (error) return done(400, `Login failed: ${error}. You can close this tab.`, new Error(`Authorization error: ${error}`));
      if (state !== expectedState) return done(400, 'State mismatch. Run the login again.', new Error('OAuth state mismatch'));
      if (!code) return done(400, 'Missing code.', new Error('Callback without code'));
      done(200, 'HackIOL: login OK. You can close this tab.', code);
    });
    const timer = setTimeout(() => {
      server.close();
      reject(new Error('Timed out waiting for the browser login (15 min).'));
    }, TIMEOUT_MS);
    server.on('error', reject);
    server.listen(OAUTH_CALLBACK_PORT, 'localhost');
  });
}

async function main(): Promise<void> {
  const provider = new IolOAuthProvider({
    onAuthorizationUrl: (url) => {
      console.log('\n>>> Open this URL and sign in to IOL with the team account (opening it for you):\n');
      console.log(url.toString());
      console.log();
      openBrowser(url.toString());
    },
  });
  // Force a fresh authorization; keep the registered client.
  await provider.invalidateCredentials('tokens');

  const callback = waitForCallback(provider.state());
  const transport = new StreamableHTTPClientTransport(new URL(MCP_SERVER_URL), { authProvider: provider });
  const first = new Client(MCP_CLIENT_INFO);
  try {
    await first.connect(transport);
    console.log('Already authorized.');
  } catch (err) {
    if (!(err instanceof UnauthorizedError)) throw err;
    const code = await callback;
    await transport.finishAuth(code);
    console.log('Authorization code exchanged; tokens saved.');
  }

  // Verify with a fresh transport + client.
  const client = new Client(MCP_CLIENT_INFO);
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP_SERVER_URL), { authProvider: provider }));
  const { tools } = await client.listTools();
  console.log(`Connected to ${MCP_SERVER_URL}: ${tools.length} tools available.`);
  console.log(`OAuth state stored at ${defaultTokenFile()} (do not commit or share it).`);
  await client.close();
  process.exit(0);
}

main().catch((err) => {
  console.error(`Login failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
