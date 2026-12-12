import { describe, expect, it } from "vitest";
import { IolOAuthProvider, McpLoginRequiredError } from "../src/mcp/oauth.js";
import type { StoredOAuthState, TokenStore } from "../src/mcp/token-store.js";

class MemoryStore implements TokenStore {
  constructor(public state: StoredOAuthState = {}) {}
  async load() {
    return structuredClone(this.state);
  }
  async save(s: StoredOAuthState) {
    this.state = JSON.parse(JSON.stringify(s));
  }
}

const tok = (n: number) => ({ access_token: `a${n}`, refresh_token: `r${n}`, token_type: "Bearer", expires_in: 900 });

describe("IolOAuthProvider", () => {
  it("picks up tokens refreshed by another process", async () => {
    const store = new MemoryStore({ tokens: tok(1) });
    const p = new IolOAuthProvider({ store });
    expect((await p.tokens())?.access_token).toBe("a1");
    store.state.tokens = tok(2);
    expect((await p.tokens())?.access_token).toBe("a2");
  });

  it("on invalid_grant keeps tokens another process already rotated", async () => {
    const store = new MemoryStore({ tokens: tok(1) });
    const p = new IolOAuthProvider({ store });
    await p.tokens(); // the SDK tries to refresh with r1...
    store.state.tokens = tok(2); // ...but another process rotated it to r2
    await p.invalidateCredentials("tokens");
    expect(store.state.tokens?.refresh_token).toBe("r2");
  });

  it("on invalid_grant clears the tokens that failed", async () => {
    const store = new MemoryStore({ tokens: tok(1), clientInformation: { client_id: "c" } });
    const p = new IolOAuthProvider({ store });
    await p.tokens();
    await p.invalidateCredentials("tokens");
    expect(store.state.tokens).toBeUndefined();
    expect(store.state.clientInformation).toEqual({ client_id: "c" });
  });

  it("is headless by default: never redirects, asks for npm run login", async () => {
    const p = new IolOAuthProvider({ store: new MemoryStore() });
    await expect(p.redirectToAuthorization(new URL("https://x"))).rejects.toBeInstanceOf(McpLoginRequiredError);
  });

  it("stores the expiry when saving tokens", async () => {
    const store = new MemoryStore();
    const p = new IolOAuthProvider({ store });
    await p.saveTokens(tok(1));
    expect(await p.hasFreshAccessToken()).toBe(true);
    store.state.tokensExpireAt = Date.now() - 1;
    expect(await p.hasFreshAccessToken()).toBe(false);
  });
});
