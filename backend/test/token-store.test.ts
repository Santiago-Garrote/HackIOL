import { describe, expect, it } from "vitest";
import type { BlobContainer } from "../src/traces/blob-logger.js";
import { AzureBlobTokenStore, getTokenStore, FileTokenStore, TOKEN_BLOB } from "../src/mcp/token-store.js";

function memoryContainer(): BlobContainer & { blobs: Map<string, string> } {
  const blobs = new Map<string, string>();
  return {
    blobs,
    read: async (name) => blobs.get(name),
    write: async (name, body) => void blobs.set(name, body),
    list: async () => [...blobs.keys()],
  };
}

describe("AzureBlobTokenStore", () => {
  it("returns an empty state when no blob exists", async () => {
    expect(await new AzureBlobTokenStore(memoryContainer()).load()).toEqual({});
  });

  it("round-trips the state through one blob", async () => {
    const container = memoryContainer();
    const store = new AzureBlobTokenStore(container);
    const state = { tokens: { access_token: "a", refresh_token: "r", token_type: "Bearer" }, tokensExpireAt: 123 };
    await store.save(state);
    expect([...container.blobs.keys()]).toEqual([TOKEN_BLOB]);
    expect(await store.load()).toEqual(state);
  });
});

describe("getTokenStore", () => {
  it("defaults to the file store", () => {
    expect(getTokenStore({})).toBeInstanceOf(FileTokenStore);
  });

  it("picks the blob store when asked", () => {
    expect(
      getTokenStore({ MCP_TOKEN_STORE: "azure-blob", AZURE_STORAGE_CONNECTION_STRING: "UseDevelopmentStorage=true" }),
    ).toBeInstanceOf(AzureBlobTokenStore);
  });

  it("fails loudly without a connection string", () => {
    expect(() => getTokenStore({ MCP_TOKEN_STORE: "azure-blob" })).toThrow(/AZURE_STORAGE_CONNECTION_STRING/);
  });
});
