/**
 * Respuestas simuladas para todas las rutas, portadas de `frontend/src/lib/api/mock.ts`
 * (sin las demoras). Guardan estado en memoria para que el flujo completo funcione:
 * la traza de `/recommend` se puede pedir, `/execute/confirm` reconoce la validación y
 * la orden pasa de `pending` a `filled` a los 2 segundos.
 *
 * Nada de esto llama al MCP. Cada ruta reemplaza su mock cuando tenga la lógica real.
 */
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
  RecommendResponse,
  StressRequest,
  StressResponse,
} from "../contracts.js";
import { addStep, startTrace } from "../traces/store.js";
import { HttpError } from "../http-error.js";
import { newId, now } from "../util.js";
import { MOCK_ANALOG_PASO, MOCK_AS_OF, MOCK_BALANCE, MOCK_IMPACTS_PASO, MOCK_MEP, mockOptions } from "./fixtures.js";

const PORTFOLIO_VALUE = 26_424_797.89;

/** `MOCK_ACCESS_MODE=confirm` hace que validar devuelva `confirmation_url`, como el modo "Confirmar operaciones". */
const accessMode = () => (process.env.MOCK_ACCESS_MODE === "confirm" ? "confirm" : "automatic");

const acceptedDdjj = new Set<string>();
const validations = new Map<string, { traceId: string }>();
const orders = new Map<string, { createdAt: number }>();

/** Saca monto y plazo de un texto como "Tengo $1.000.000 para 30 días". */
export function parseIntent(text: string): { amount: number; termDays: number } {
  const amountMatch = text.replace(/\./g, "").match(/\$?\s*(\d+(?:,\d+)?)\s*(mil|k|palos?|millones?|m)?/i);
  let amount = amountMatch ? Number(amountMatch[1].replace(",", ".")) : 1_000_000;
  const unit = amountMatch?.[2]?.toLowerCase();
  if (unit === "mil" || unit === "k") amount *= 1_000;
  if (unit && (unit.startsWith("palo") || unit.startsWith("millon") || unit === "m")) amount *= 1_000_000;
  const daysMatch = text.match(/(\d+)\s*d[ií]as?/i);
  const monthsMatch = text.match(/(\d+)\s*mes(es)?/i);
  const termDays = daysMatch ? Number(daysMatch[1]) : monthsMatch ? Number(monthsMatch[1]) * 30 : 30;
  return { amount, termDays };
}

export function mockBalance(): Balance {
  return { ...MOCK_BALANCE, asOf: now() };
}

export function mockRecommend(req: RecommendRequest): RecommendResponse {
  const { amount, termDays } = parseIntent(req.text);
  const trace = startTrace("recommend");
  addStep(trace.id, "trigger", `Pedido del usuario: "${req.text}" (perfil ${req.profile})`);
  addStep(trace.id, "data", "Tasas de caución, curva de LECAPs y dólar MEP consultados en IOL", {
    tools: ["get_caucion_rates", "get_yield_curve", "get_asset_quote"],
  });
  const options = mockOptions(amount, termDays, trace.id);
  addStep(trace.id, "alternatives", `${options.length} opciones comparadas`, options.map((o) => o.id));
  addStep(trace.id, "decision", `Primera opción: ${options[0].title}`);
  return {
    intent: { amount: { currency: "ARS", amount }, termDays },
    options,
    mep: MOCK_MEP,
    asOf: MOCK_AS_OF,
    traceId: trace.id,
  };
}

export function mockStress(req: StressRequest): StressResponse {
  const trace = startTrace("stress");
  addStep(trace.id, "trigger", `Titular: "${req.headline}"`);
  if (/messi|marte|alien|zombie/i.test(req.headline)) {
    addStep(trace.id, "reasoning", "Ninguna crisis del catálogo se parece a este titular");
    return {
      headline: req.headline,
      analog: null,
      noPrecedent: true,
      impacts: [],
      total: { pct: 0, amount: { currency: "ARS", amount: 0 } },
      traceId: trace.id,
    };
  }
  addStep(trace.id, "reasoning", `Crisis más parecida: ${MOCK_ANALOG_PASO.name}`, MOCK_ANALOG_PASO);
  addStep(trace.id, "data", "Precios históricos de la ventana del evento", { tools: ["get_price_history"] });
  const totalAmount = MOCK_IMPACTS_PASO.reduce((acc, i) => acc + i.impact.amount, 0);
  addStep(trace.id, "decision", `Impacto total si se repite: ${Math.round(totalAmount)} ARS`);
  return {
    headline: req.headline,
    analog: MOCK_ANALOG_PASO,
    noPrecedent: false,
    impacts: MOCK_IMPACTS_PASO,
    total: { pct: totalAmount / PORTFOLIO_VALUE, amount: { currency: "ARS", amount: totalAmount } },
    portfolioValue: { currency: "ARS", amount: PORTFOLIO_VALUE },
    traceId: trace.id,
  };
}

export function mockValidate(req: ExecuteValidateRequest): ExecuteValidateResponse {
  const trace = startTrace("execute", [req.option.traceId]);
  addStep(trace.id, "trigger", `Ejecutar: ${req.option.title}`);
  const needsDdjj = req.option.kind === "mep" && !(req.ddjjAcceptToken && acceptedDdjj.has(req.ddjjAcceptToken));
  if (needsDdjj) {
    addStep(trace.id, "validation", "IOL pide una declaración jurada antes de operar");
    return {
      status: "requires_ddjj",
      ddjj: {
        requestToken: newId("ddjj-req"),
        title: "Declaración jurada para operar dólar MEP",
        text: "Declaro que no operé dólar oficial en los últimos 90 días y que no lo haré en los próximos 90 días.",
      },
      traceId: trace.id,
    };
  }
  const fees = req.option.fees;
  const cost = {
    amount: req.option.amount,
    fees,
    total: { currency: req.option.amount.currency, amount: req.option.amount.amount + fees.amount },
  };
  if (accessMode() === "confirm") {
    addStep(trace.id, "validation", "Validada. Modo confirmar: el usuario confirma desde el link de IOL", cost);
    return {
      status: "confirmation_url",
      confirmationUrl: `https://mcp.invertironline.com/confirm/${newId("c")}`,
      cost,
      risks: req.option.risks,
      traceId: trace.id,
    };
  }
  const validationId = newId("val");
  validations.set(validationId, { traceId: trace.id });
  addStep(trace.id, "validation", "Validada por IOL", { validationId, cost });
  return { status: "ok", validationId, cost, risks: req.option.risks, traceId: trace.id };
}

/** Mock: no llama a `accept_ddjj`. La DDJJ real solo se acepta con el sí explícito del usuario. */
export function mockAcceptDdjj(req: AcceptDdjjRequest): AcceptDdjjResponse {
  const token = newId("ddjj-ok");
  acceptedDdjj.add(token);
  addStep(req.traceId, "confirmation", "El usuario aceptó la declaración jurada");
  return { ddjjAcceptToken: token };
}

export function mockConfirm(req: ExecuteConfirmRequest): ExecuteConfirmResponse {
  if (!validations.has(req.validationId)) throw new HttpError(409, "Validación inexistente o vencida");
  validations.delete(req.validationId);
  addStep(req.traceId, "confirmation", "El usuario confirmó la operación");
  const orderId = newId("ord");
  orders.set(orderId, { createdAt: Date.now() });
  const status: OrderStatus = { orderId, state: "pending", updatedAt: now() };
  addStep(req.traceId, "outcome", `Orden ${orderId} enviada al simulador`, status);
  return { orderId, status, traceId: req.traceId };
}

export function mockOrderStatus(orderId: string): OrderStatus {
  const order = orders.get(orderId);
  if (!order) throw new HttpError(404, `Orden ${orderId} no encontrada`);
  const state = Date.now() - order.createdAt > 2_000 ? "filled" : "pending";
  return { orderId, state, updatedAt: now() };
}
