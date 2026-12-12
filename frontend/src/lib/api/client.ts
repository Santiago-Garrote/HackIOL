import type {
  AcceptDdjjRequest,
  AcceptDdjjResponse,
  Balance,
  ExecuteConfirmRequest,
  ExecuteConfirmResponse,
  ExecuteValidateRequest,
  ExecuteValidateResponse,
  OrderStatus,
  RecommendRequest,
  RuleFireRequest,
  RuleFireResponse,
  StandingRule,
  RecommendResponse,
  StressRequest,
  StressResponse,
  Trace,
} from "@/lib/contracts";
import { httpApi } from "./http";

/** Todo lo que el frontend le pide al backend. Siempre el backend real: no hay datos de prueba. */
export interface Api {
  getBalance(): Promise<Balance>;
  recommend(req: RecommendRequest): Promise<RecommendResponse>;
  stress(req: StressRequest): Promise<StressResponse>;
  validateExecution(req: ExecuteValidateRequest): Promise<ExecuteValidateResponse>;
  acceptDdjj(req: AcceptDdjjRequest): Promise<AcceptDdjjResponse>;
  confirmExecution(req: ExecuteConfirmRequest): Promise<ExecuteConfirmResponse>;
  getOrderStatus(orderId: string): Promise<OrderStatus>;
  getTrace(id: string): Promise<Trace>;
  /** Trazas de la sesión, la más nueva primero. Alimenta Trazas y Actividad. */
  listTraces(): Promise<Trace[]>;
  /** Registra que una regla permanente se activó y devuelve la traza que la cuenta (#93). */
  fireRule(req: RuleFireRequest): Promise<RuleFireResponse>;
  /** Reglas permanentes guardadas en el backend (sobreviven al navegador). */
  getRules(): Promise<StandingRule[]>;
  /** Guarda la lista completa de reglas y devuelve la guardada. */
  saveRules(rules: StandingRule[]): Promise<StandingRule[]>;
  /** ¿Está conectada la cuenta de IOL? (`GET /mcp/status`, cacheado 30 s en el backend). */
  getMcpStatus(): Promise<McpStatus>;
  /** Arranca el OAuth web; el navegador va a `authorizationUrl` (`POST /mcp/connect`). */
  connectMcp(req?: McpConnectRequest, connectKey?: string): Promise<{ authorizationUrl: string }>;
  /** Borra los tokens guardados (`POST /mcp/disconnect`). */
  disconnectMcp(connectKey?: string): Promise<McpStatus>;
}

/** Estado de la conexión con el MCP de IOL. Nunca trae tokens. */
export interface McpStatus {
  connected: boolean;
  /** Vencimiento del access token actual (ISO); se renueva solo. */
  expiresAt?: string;
  error?: string;
}

export interface McpConnectRequest {
  /** Reemplazar la cuenta ya conectada. Sin esto, el backend responde 409 si hay una. */
  reconnect?: boolean;
  /** Página a la que vuelve el navegador después de autorizar ("/stress"). */
  returnTo?: string;
}

/**
 * El cliente siempre llama al backend en `NEXT_PUBLIC_API_URL` (ver `http.ts`). Nunca cae a datos
 * de prueba: si un endpoint no está desplegado o IOL falla, la pantalla lo dice (ver `describeError`).
 */
export const api: Api = httpApi;
