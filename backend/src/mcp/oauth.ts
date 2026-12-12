/**
 * OAuthClientProvider for the IOL MCP, backed by a TokenStore.
 *
 * - Dynamic client registration (public client, PKCE S256, no client secret).
 *   The registered client is persisted and reused on later runs.
 * - Interactive mode (scripts/login.ts): `redirectToAuthorization` hands the
 *   URL to a callback that opens the browser.
 * - Headless mode (backend): `redirectToAuthorization` throws McpLoginRequiredError,
 *   never opens a browser.
 * - Refresh: the SDK refreshes on a 401; `ensureFreshTokens` also refreshes
 *   proactively when the stored access token is (about to be) expired.
 * - IOL rotates refresh tokens, and several processes may share the store
 *   (backend + login/smoke scripts). So state is re-read from the store on every
 *   access (a refresh done by another process is picked up), and an
 *   invalid_grant only clears the stored tokens if they are the ones that failed.
 */
import { auth } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import { randomBytes } from 'node:crypto';
import { getTokenStore, type StoredOAuthState, type TokenStore } from './token-store.js';

export const MCP_SERVER_URL = process.env.MCP_SERVER_URL ?? 'https://mcp.invertironline.com';
export const OAUTH_CALLBACK_PORT = Number(process.env.MCP_OAUTH_CALLBACK_PORT ?? 8765);
export const OAUTH_REDIRECT_URL = `http://localhost:${OAUTH_CALLBACK_PORT}/callback`;

/** Refresh this long before the access token's stated expiry. */
const EXPIRY_SKEW_MS = 60_000;

export class McpLoginRequiredError extends Error {
  constructor() {
    super('IOL MCP is not authorized (or the refresh token was rejected). Run `npm run login` in backend/.');
    this.name = 'McpLoginRequiredError';
  }
}

export interface IolOAuthProviderOptions {
  store?: TokenStore;
  /** Set only by the login flows (CLI script, web connect). Without it the provider is headless. */
  onAuthorizationUrl?: (url: URL) => void | Promise<void>;
  /** OAuth redirect URL; default the CLI's localhost callback. The web flow passes `<backend>/mcp/callback`. */
  redirectUrl?: string;
}

/**
 * Extra fields kept next to StoredOAuthState in the same JSON (blob or file):
 * - `clients`: one dynamically registered client per redirect URL (CLI localhost, web callback).
 * - `tokensClient`: the client that issued the stored tokens. Refreshes must use it.
 */
export type IolOAuthState = StoredOAuthState & {
  clients?: Record<string, OAuthClientInformationMixed>;
  tokensClient?: OAuthClientInformationMixed;
};

const redirectUrisOf = (info: OAuthClientInformationMixed | undefined) =>
  (info as { redirect_uris?: string[] } | undefined)?.redirect_uris;

export class IolOAuthProvider implements OAuthClientProvider {
  private readonly store: TokenStore;
  private readonly onAuthorizationUrl?: (url: URL) => void | Promise<void>;
  private readonly redirect: string;
  /** Tokens last handed to the SDK: the ones an invalid_grant refers to. */
  private lastTokens?: OAuthTokens;
  private readonly stateValue = randomBytes(16).toString('hex');

  constructor(opts: IolOAuthProviderOptions = {}) {
    this.store = opts.store ?? getTokenStore();
    this.onAuthorizationUrl = opts.onAuthorizationUrl;
    this.redirect = opts.redirectUrl ?? OAUTH_REDIRECT_URL;
  }

  /** A login flow (CLI or web) registers/uses the client of its redirect URL; headless uses the token's client. */
  protected get interactive(): boolean {
    return this.onAuthorizationUrl !== undefined;
  }

  get redirectUrl(): string {
    return this.redirect;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'HackIOL backend',
      redirect_uris: [this.redirect],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  /** OAuth `state` for this process; the login script checks it on the callback. */
  state(): string {
    return this.stateValue;
  }

  protected read(): Promise<IolOAuthState> {
    return this.store.load();
  }

  protected async update(patch: Partial<IolOAuthState>): Promise<void> {
    // Re-read so a concurrent writer's fields we don't touch are kept.
    const current = await this.store.load();
    await this.store.save({ ...current, ...patch });
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    const s = await this.read();
    // Refresh (headless): the client that issued the tokens, whatever its redirect URL.
    if (!this.interactive && s.tokens && s.tokensClient) return s.tokensClient;
    const byRedirect = s.clients?.[this.redirect];
    if (byRedirect) return byRedirect;
    // Legacy single registration: drop it if it was made for a different redirect URL.
    const info = s.clientInformation;
    const uris = redirectUrisOf(info);
    if (info && uris && !uris.includes(this.redirect)) return undefined;
    return info;
  }

  async saveClientInformation(info: OAuthClientInformationMixed): Promise<void> {
    const s = await this.read();
    const patch: Partial<IolOAuthState> = { clients: { ...s.clients, [this.redirect]: info } };
    if (this.redirect === OAUTH_REDIRECT_URL) patch.clientInformation = info;
    // The SDK re-saves the client stamped with the issuer: keep tokensClient in step.
    if (s.tokensClient?.client_id === info.client_id) patch.tokensClient = info;
    await this.update(patch);
  }

  async tokens(): Promise<OAuthTokens | undefined> {
    this.lastTokens = (await this.read()).tokens;
    return this.lastTokens;
  }

  async saveTokens(tokens: OAuthTokens): Promise<void> {
    const tokensExpireAt =
      typeof tokens.expires_in === 'number' ? Date.now() + tokens.expires_in * 1000 : undefined;
    // Remember which client got these tokens: a later refresh has to use the same client_id.
    const tokensClient = await this.clientInformation();
    await this.update({ tokens, tokensExpireAt, tokensClient });
  }

  async redirectToAuthorization(url: URL): Promise<void> {
    if (!this.onAuthorizationUrl) throw new McpLoginRequiredError();
    await this.onAuthorizationUrl(url);
  }

  async saveCodeVerifier(codeVerifier: string): Promise<void> {
    await this.update({ codeVerifier });
  }

  async codeVerifier(): Promise<string> {
    const v = (await this.read()).codeVerifier;
    if (!v) throw new Error('No PKCE code verifier stored; start the login again.');
    return v;
  }

  async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): Promise<void> {
    if (scope === 'discovery') return;
    const patch: Partial<IolOAuthState> = {};
    if (scope === 'all' || scope === 'client') {
      const s = await this.read();
      const { [this.redirect]: _dropped, ...clients } = s.clients ?? {};
      patch.clients = clients;
      const legacyUris = redirectUrisOf(s.clientInformation);
      if (!legacyUris || legacyUris.includes(this.redirect)) patch.clientInformation = undefined;
      if (!this.interactive) patch.tokensClient = undefined;
    }
    if (scope === 'all' || scope === 'tokens') {
      const stored = (await this.read()).tokens;
      // Another process already refreshed: keep its tokens, the SDK retries with them.
      const refreshedElsewhere =
        stored?.refresh_token !== undefined &&
        this.lastTokens?.refresh_token !== undefined &&
        stored.refresh_token !== this.lastTokens.refresh_token;
      if (!refreshedElsewhere) {
        patch.tokens = undefined;
        patch.tokensExpireAt = undefined;
        patch.tokensClient = undefined;
      }
    }
    if (scope === 'all' || scope === 'verifier') patch.codeVerifier = undefined;
    await this.update(patch);
  }

  /** True when there is an access token that is not (about to be) expired. */
  async hasFreshAccessToken(): Promise<boolean> {
    const s = await this.read();
    if (!s.tokens?.access_token) return false;
    return s.tokensExpireAt === undefined || s.tokensExpireAt - EXPIRY_SKEW_MS > Date.now();
  }

  async hasRefreshToken(): Promise<boolean> {
    return Boolean((await this.read()).tokens?.refresh_token);
  }
}

/**
 * Provider for the web connect flow (`POST /mcp/connect` → IOL consent → `GET /mcp/callback`).
 * Uses its own registered client (redirect `<backend>/mcp/callback`), keeps the PKCE verifier and
 * `state` in memory (the route holds them between the two requests), never reads or clears the
 * tokens in use until the code exchange saves new ones (so a reconnect that is abandoned keeps
 * the current session working).
 */
export class WebLoginProvider extends IolOAuthProvider {
  private verifier?: string;
  private readonly stateParam: string;
  /** Set by the SDK in `auth()` when it builds the consent URL. */
  authorizationUrl?: URL;

  constructor(opts: { store?: TokenStore; redirectUrl: string; state?: string; codeVerifier?: string }) {
    super({ store: opts.store, redirectUrl: opts.redirectUrl });
    this.stateParam = opts.state ?? randomBytes(16).toString('hex');
    this.verifier = opts.codeVerifier;
  }

  protected override get interactive(): boolean {
    return true;
  }

  override state(): string {
    return this.stateParam;
  }

  override async tokens(): Promise<OAuthTokens | undefined> {
    return undefined;
  }

  override async redirectToAuthorization(url: URL): Promise<void> {
    this.authorizationUrl = url;
  }

  override async saveCodeVerifier(codeVerifier: string): Promise<void> {
    this.verifier = codeVerifier;
  }

  override async codeVerifier(): Promise<string> {
    if (!this.verifier) throw new Error('No PKCE code verifier for this login; start it again.');
    return this.verifier;
  }

  override async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): Promise<void> {
    if (scope === 'all' || scope === 'verifier') this.verifier = undefined;
    if (scope === 'all' || scope === 'client') {
      const { [this.redirectUrl]: _dropped, ...clients } = (await this.read()).clients ?? {};
      await this.update({ clients });
    }
  }
}

/** Forget the stored tokens (web "Desconectar"). Keeps the registered clients. */
export async function clearStoredTokens(store: TokenStore = getTokenStore()): Promise<void> {
  const current: IolOAuthState = await store.load();
  await store.save({ ...current, tokens: undefined, tokensExpireAt: undefined, tokensClient: undefined } as IolOAuthState);
}

/**
 * Proactively refresh an expired access token before connecting. Headless:
 * throws McpLoginRequiredError if there is nothing usable to refresh with.
 */
export async function ensureFreshTokens(provider: IolOAuthProvider): Promise<void> {
  if (await provider.hasFreshAccessToken()) return;
  if (!(await provider.hasRefreshToken())) throw new McpLoginRequiredError();
  // With a stored refresh token, auth() refreshes; if the refresh is rejected it
  // falls back to a new authorization, which a headless provider turns into an error.
  const result = await auth(provider, { serverUrl: MCP_SERVER_URL });
  if (result !== 'AUTHORIZED') throw new McpLoginRequiredError();
}
