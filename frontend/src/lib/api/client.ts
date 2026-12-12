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
import { API_URL, httpApi } from "./http";
import { mockApi } from "./mock";

/** Todo lo que el frontend le pide al backend. Mock y HTTP implementan lo mismo. */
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
  /** Reglas permanentes guardadas. Live: backend (sobreviven al navegador); mock: localStorage. */
  getRules(): Promise<StandingRule[]>;
  /** Guarda la lista completa de reglas y devuelve la guardada. */
  saveRules(rules: StandingRule[]): Promise<StandingRule[]>;
}

const FORCE_MOCKS = /^(1|true|yes)$/i.test(process.env.NEXT_PUBLIC_USE_MOCKS ?? "");

/**
 * Con `NEXT_PUBLIC_API_URL` configurada se usa el backend real; los mocks solo si no hay URL
 * o si se fuerzan con `NEXT_PUBLIC_USE_MOCKS=1`. En modo live nunca se cae a datos de prueba:
 * si un endpoint no está desplegado, la pantalla lo dice (ver `describeError`).
 * `NEXT_PUBLIC_API_MODE=live` (variable vieja) sigue activando el backend en localhost:8000.
 */
export const API_MODE: "live" | "mock" =
  !FORCE_MOCKS && (API_URL !== "" || process.env.NEXT_PUBLIC_API_MODE === "live") ? "live" : "mock";

export const api: Api = API_MODE === "live" ? httpApi : mockApi;
