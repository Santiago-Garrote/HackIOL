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
  RecommendResponse,
  StressRequest,
  StressResponse,
  Trace,
} from "@/lib/contracts";
import { httpApi } from "./http";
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
  /** Registra que una regla permanente se activó y devuelve la traza que la cuenta (#93). */
  fireRule(req: RuleFireRequest): Promise<RuleFireResponse>;
}

/** `NEXT_PUBLIC_API_MODE=live` usa el backend; cualquier otro valor usa los mocks. */
export const API_MODE = process.env.NEXT_PUBLIC_API_MODE === "live" ? "live" : "mock";

export const api: Api = API_MODE === "live" ? httpApi : mockApi;
