/**
 * Persistence for the IOL MCP OAuth state: tokens, the dynamically registered
 * client, and the PKCE code verifier of an in-flight login.
 *
 * Adapters:
 * - FileTokenStore (default): one JSON file, path from MCP_TOKEN_FILE,
 *   default `backend/.data/iol-token.json` (ignored by git as a dotdir).
 * - AzureBlobTokenStore: one JSON blob (`iol-token.json`) with the same shape, so the
 *   token survives container restarts. Selected with `MCP_TOKEN_STORE=azure-blob`, plus
 *   `AZURE_STORAGE_CONNECTION_STRING` and optionally `TOKEN_CONTAINER` (default `token`).
 *   Run `npm run login` with those variables set to seed it from your machine.
 *
 * Never log the contents of this state: it holds bearer and refresh tokens.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { azureBlobContainer, type BlobContainer } from "../traces/blob-logger.js";
import type {
  OAuthClientInformationMixed,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';

export interface StoredOAuthState {
  /** Stored exactly as the SDK hands them to saveTokens (incl. `issuer`). */
  tokens?: OAuthTokens;
  /** Epoch ms when the access token expires, computed at save time. */
  tokensExpireAt?: number;
  clientInformation?: OAuthClientInformationMixed;
  codeVerifier?: string;
}

export interface TokenStore {
  load(): Promise<StoredOAuthState>;
  save(state: StoredOAuthState): Promise<void>;
}

/** backend/ root, whether running from src/mcp (tsx) or dist/mcp (node). */
const BACKEND_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function defaultTokenFile(): string {
  return process.env.MCP_TOKEN_FILE
    ? resolve(process.env.MCP_TOKEN_FILE)
    : resolve(BACKEND_ROOT, '.data', 'iol-token.json');
}

export class FileTokenStore implements TokenStore {
  constructor(private readonly path: string = defaultTokenFile()) {}

  async load(): Promise<StoredOAuthState> {
    try {
      return JSON.parse(await readFile(this.path, 'utf8')) as StoredOAuthState;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw err;
    }
  }

  /** Atomic write (temp file + rename): a lost rotated refresh token forces a re-login. */
  async save(state: StoredOAuthState): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
    await rename(tmp, this.path);
  }
}

export const TOKEN_BLOB = "iol-token.json";

export class AzureBlobTokenStore implements TokenStore {
  constructor(private readonly container: BlobContainer) {}

  async load(): Promise<StoredOAuthState> {
    const body = await this.container.read(TOKEN_BLOB);
    return body ? (JSON.parse(body) as StoredOAuthState) : {};
  }

  async save(state: StoredOAuthState): Promise<void> {
    await this.container.write(TOKEN_BLOB, JSON.stringify(state, null, 2));
  }
}

export function getTokenStore(env: NodeJS.ProcessEnv = process.env): TokenStore {
  if (env.MCP_TOKEN_STORE === "azure-blob") {
    if (!env.AZURE_STORAGE_CONNECTION_STRING) {
      throw new Error("MCP_TOKEN_STORE=azure-blob needs AZURE_STORAGE_CONNECTION_STRING");
    }
    return new AzureBlobTokenStore(azureBlobContainer(env.AZURE_STORAGE_CONNECTION_STRING, env.TOKEN_CONTAINER || "token"));
  }
  return new FileTokenStore();
}
