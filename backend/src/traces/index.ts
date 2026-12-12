import type { Config } from "../config.js";
import { azureBlobContainer, BlobTraceLogger } from "./blob-logger.js";
import { InMemoryTraceLogger } from "./memory-logger.js";
import type { TraceLogger } from "./types.js";

export * from "./types.js";
export { InMemoryTraceLogger } from "./memory-logger.js";
export { azureBlobContainer, BlobTraceLogger, type BlobContainer } from "./blob-logger.js";

/** Azure Blob Storage si hay `AZURE_STORAGE_CONNECTION_STRING`; si no, en memoria. */
export function createTraceLogger(store: Config["traceStore"]): TraceLogger {
  if (store.kind === "azure") return new BlobTraceLogger(azureBlobContainer(store.connectionString, store.container));
  return new InMemoryTraceLogger();
}
