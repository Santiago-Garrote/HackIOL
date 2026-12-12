/**
 * Configuración desde el entorno. Los scripts `dev` y `start` cargan `backend/.env`
 * si existe (`--env-file-if-exists`); la lista de variables está en `env.example`.
 * No hay modo de datos de prueba: el backend siempre habla con el MCP real de IOL.
 */
export interface Config {
  port: number;
  corsOrigin: string[];
  /** Con connection string, las trazas van a Azure Blob Storage (#24); sin ella, en memoria. */
  traceStore: { kind: "memory" } | { kind: "azure"; connectionString: string; container: string };
  /**
   * Estado que tiene que sobrevivir a reinicios (opciones recomendadas, crisis descubiertas,
   * reglas, listado de trazas). Con connection string, Azure Blob (`STATE_CONTAINER`, default
   * `state`); sin ella, en memoria.
   */
  stateStore: { kind: "memory" } | { kind: "azure"; connectionString: string; container: string };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 8000),
    corsOrigin: (env.CORS_ORIGIN ?? "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean),
    traceStore: env.AZURE_STORAGE_CONNECTION_STRING
      ? { kind: "azure", connectionString: env.AZURE_STORAGE_CONNECTION_STRING, container: env.TRACE_CONTAINER || "traces" }
      : { kind: "memory" },
    stateStore: env.AZURE_STORAGE_CONNECTION_STRING
      ? { kind: "azure", connectionString: env.AZURE_STORAGE_CONNECTION_STRING, container: env.STATE_CONTAINER || "state" }
      : { kind: "memory" },
  };
}
