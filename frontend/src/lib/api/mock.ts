import type { ExecuteValidateRequest, ExecuteValidateResponse, OrderStatus, Trace, TraceStep, TraceStepKind } from "@/lib/contracts";
import type { Api } from "./client";
import { checkPolicy, PROFILE_ALLOW_LIST } from "@/lib/policy";
import { MOCK_ANALOG_PASO, MOCK_AS_OF, MOCK_BALANCE, MOCK_IMPACTS_PASO, MOCK_MEP, mockOptions } from "./fixtures";
import { findMockStock, mockEquityOption } from "./fixtures";

/**
 * API simulada en memoria, para desarrollar sin backend.
 *
 * Modo de acceso: `NEXT_PUBLIC_MOCK_ACCESS_MODE=confirm` hace que validar devuelva
 * un `confirmation_url` (modo "Confirmar operaciones" del MCP). Por defecto es automático.
 * Las opciones de dólar MEP piden DDJJ, como en IOL.
 */

const PORTFOLIO_VALUE = 26_424_797.89;

const ACCESS_MODE = process.env.NEXT_PUBLIC_MOCK_ACCESS_MODE === "confirm" ? "confirm" : "automatic";

const delay = (ms = 500) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;

const traces = new Map<string, Trace>();
const acceptedDdjj = new Set<string>();
const validations = new Map<string, { traceId: string }>();
const orders = new Map<string, { createdAt: number; traceId: string; outcomeLogged: boolean }>();
/** Traza de cada DDJJ pedida (por requestToken) y aceptada (por ddjjAcceptToken). */
const ddjjTraceByRequest = new Map<string, string>();
const ddjjTraceByAccept = new Map<string, string>();

function startTrace(kind: Trace["kind"], links: string[] = []): Trace {
  const trace: Trace = { id: newId("trace"), kind, createdAt: now(), links, steps: [] };
  traces.set(trace.id, trace);
  return trace;
}

/**
 * Agrega un paso. El disparador es uno solo por traza y va primero: si la traza ya
 * tiene uno (por ejemplo, al retomarla después de la DDJJ), el nuevo se ignora.
 */
function addStep(traceId: string, step: TraceStepKind, summary: string, detail?: unknown) {
  const trace = traces.get(traceId);
  if (!trace) return;
  const entry: TraceStep = { step, at: now(), summary, detail };
  if (step === "trigger") {
    if (trace.steps.some((s) => s.step === "trigger")) return;
    trace.steps.unshift(entry);
    return;
  }
  trace.steps.push(entry);
}

/**
 * Traza de una ejecución. Si viene con la DDJJ aceptada, sigue la misma traza que
 * pidió la DDJJ, así el pedido y la aceptación quedan en el mismo paso a paso.
 */
function startExecutionTrace(req: ExecuteValidateRequest): Trace {
  const previous = req.ddjjAcceptToken ? traces.get(ddjjTraceByAccept.get(req.ddjjAcceptToken) ?? "") : undefined;
  if (previous) return previous;
  return startTrace("execute", [req.option.traceId]);
}

/** Saca monto y plazo de un texto como "Tengo $1.000.000 para 30 días". */
function parseIntent(text: string): { amount: number; termDays: number } {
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

export const mockApi: Api = {
  async getBalance() {
    await delay(300);
    return { ...MOCK_BALANCE, asOf: now() };
  },

  async recommend(req) {
    await delay();
    const { amount, termDays } = parseIntent(req.text);
    const trace = startTrace("recommend");
    addStep(trace.id, "trigger", `Pedido del usuario: "${req.text}" (perfil ${req.profile})`);
    addStep(trace.id, "data", "Tasas de caución, curva de LECAPs y dólar MEP consultados en IOL", {
      tools: ["get_caucion_rates", "get_yield_curve", "get_asset_quote"],
    });
    const options = mockOptions(amount, termDays, trace.id);
    // "compralo en GGAL": si el texto nombra una acción, va primera (y la política de perfil decide si se puede).
    const stock = findMockStock(req.text);
    if (stock) options.unshift(mockEquityOption(stock, amount, termDays, trace.id));
    addStep(trace.id, "alternatives", `${options.length} opciones comparadas`, options.map((o) => o.id));
    addStep(trace.id, "decision", `Primera opción: ${options[0].title}`);
    return {
      intent: { amount: { currency: "ARS", amount }, termDays },
      options,
      mep: MOCK_MEP,
      asOf: MOCK_AS_OF,
      traceId: trace.id,
    };
  },

  async stress(req) {
    await delay(800);
    const trace = startTrace("stress");
    addStep(trace.id, "trigger", `Titular: "${req.headline}"`);
    const noPrecedent = /messi|marte|alien|zombie/i.test(req.headline);
    if (noPrecedent) {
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
  },

  async validateExecution(req): Promise<ExecuteValidateResponse> {
    await delay();
    const trace = startExecutionTrace(req);
    addStep(trace.id, "trigger", `Ejecutar: ${req.option.title}`);
    // Política de perfil (#77): corre antes de cualquier validate_*. Si bloquea, a IOL no se le pide nada.
    const policy = checkPolicy(req.profile, req.option);
    if (!policy.allowed) {
      addStep(trace.id, "validation", `Bloqueado por el perfil ${req.profile}. No se le pidió nada a IOL.`, {
        profile: req.profile,
        kind: req.option.kind,
        allowList: PROFILE_ALLOW_LIST[req.profile],
        reason: policy.reason,
      });
      return { status: "blocked", reason: policy.reason, traceId: trace.id };
    }
    addStep(trace.id, "validation", `Perfil ${req.profile}: ${req.option.instrument} está permitido`);
    const needsDdjj = req.option.kind === "mep" && !(req.ddjjAcceptToken && acceptedDdjj.has(req.ddjjAcceptToken));
    if (needsDdjj) {
      addStep(trace.id, "validation", "IOL pide una declaración jurada antes de operar");
      const requestToken = newId("ddjj-req");
      ddjjTraceByRequest.set(requestToken, trace.id);
      return {
        status: "requires_ddjj",
        ddjj: {
          requestToken,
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
    if (ACCESS_MODE === "confirm") {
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
  },

  async acceptDdjj(req) {
    await delay(300);
    const token = newId("ddjj-ok");
    acceptedDdjj.add(token);
    const traceId = ddjjTraceByRequest.get(req.requestToken) ?? req.traceId;
    ddjjTraceByAccept.set(token, traceId);
    addStep(traceId, "confirmation", "El usuario aceptó la declaración jurada");
    return { ddjjAcceptToken: token };
  },

  async confirmExecution(req) {
    await delay(600);
    if (!validations.has(req.validationId)) throw new Error("Validación inexistente o vencida");
    addStep(req.traceId, "confirmation", "El usuario confirmó la operación");
    const orderId = newId("ord");
    orders.set(orderId, { createdAt: Date.now(), traceId: req.traceId, outcomeLogged: false });
    const status: OrderStatus = { orderId, state: "pending", updatedAt: now() };
    addStep(req.traceId, "outcome", `Orden ${orderId} enviada al simulador`, status);
    return { orderId, status, traceId: req.traceId };
  },

  async getOrderStatus(orderId) {
    await delay(300);
    const order = orders.get(orderId);
    if (!order) throw new Error(`Orden ${orderId} no encontrada`);
    const state = Date.now() - order.createdAt > 2_000 ? "filled" : "pending";
    const status: OrderStatus = { orderId, state, updatedAt: now() };
    if (state === "filled" && !order.outcomeLogged) {
      order.outcomeLogged = true;
      addStep(order.traceId, "outcome", "Orden ejecutada en el simulador", { ...status, tool: "get_order_status" });
    }
    return status;
  },

  async getTrace(id) {
    await delay(200);
    const trace = traces.get(id);
    if (!trace) throw new Error(`Traza ${id} no encontrada`);
    return structuredClone(trace);
  },
};
