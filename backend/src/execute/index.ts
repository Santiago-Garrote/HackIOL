/**
 * Ejecución real contra el MCP de IOL: validar → (DDJJ con el sí del usuario) → confirmar → estado.
 *
 * Reglas que este módulo garantiza (ver CLAUDE.md y docs/info/mcp.md):
 * - Nunca se llama a `place_*`/`subscribe_fci` sin una validación vigente, emitida por `validate_*`
 *   y guardada acá (server-side, con vencimiento). El `validation_id` es de un solo uso.
 * - Nunca se llama a `accept_ddjj` sin que el request diga que el usuario aceptó (`accepted: true`)
 *   y con un `request_token` que haya salido de un `get_ddjj` nuestro.
 * - Órdenes en dólares de más de USD 1.000 se rechazan antes de llamar a IOL.
 */
import type {
  AcceptDdjjRequest,
  AcceptDdjjResponse,
  ExecuteConfirmRequest,
  ExecuteConfirmResponse,
  ExecuteValidateRequest,
  ExecuteValidateResponse,
  ExecutionCost,
  Money,
  Option,
  OrderState,
  OrderStatus,
} from "../contracts.js";
import { HttpError } from "../http-error.js";
import type { McpClient } from "../mcp/types.js";
import { addStep, startTrace } from "../traces/store.js";
import { now } from "../util.js";

/** Tope por orden de la competencia. */
export const MAX_ORDER_USD = 1_000;
/** Cuánto vive una validación si IOL no dice otra cosa. */
const DEFAULT_VALIDATION_TTL_MS = 5 * 60_000;

/** Una operación concreta de IOL: los argumentos de `validate_*`, que se repiten en `place_*`. */
export type IolOperation =
  | { kind: "order"; args: { asset: string; market: string; side: "buy" | "sell"; type: "market"; settlement_term: "t0" | "t1"; amount?: number; quantity?: number } }
  | { kind: "caucion"; args: { caucion_type: "colocadora"; currency: "ARS" | "USD"; amount: number; days: number } }
  | { kind: "fci"; args: { asset: string; amount: number } };

const VALIDATE_TOOL = { order: "validate_order", caucion: "validate_caucion", fci: "validate_fci_subscription" } as const;
const PLACE_TOOL = { order: "place_order", caucion: "place_caucion", fci: "subscribe_fci" } as const;

/**
 * Traduce la `Option` del Recomendador a la operación de IOL, usando el `order` que ya calculó.
 * MEP: el Recomendador arma la compra de AL30 en pesos (primera pata); la venta de AL30D se hace
 * después de que liquida la compra, así que acá se ejecuta solo esa compra.
 */
export function operationFor(option: Option): IolOperation {
  const o = option.order;
  if (!o || typeof o !== "object") throw new HttpError(400, "La opción no trae la orden a mandar a IOL");
  if (o.type === "caucion") {
    if (o.currency !== "ARS" && o.currency !== "USD") throw new HttpError(400, `Caución en ${o.currency} no soportada`);
    return { kind: "caucion", args: { caucion_type: "colocadora", currency: o.currency, amount: o.amount, days: o.termDays } };
  }
  if (option.kind === "fci") {
    if (!o.amount) throw new HttpError(400, "La suscripción al FCI necesita un monto");
    return { kind: "fci", args: { asset: o.symbol, amount: o.amount } };
  }
  if (o.amount == null && o.quantity == null) throw new HttpError(400, "La orden necesita monto o nominales");
  return {
    kind: "order",
    args: {
      asset: o.symbol,
      market: o.market,
      side: o.side,
      type: "market",
      settlement_term: o.settlementTerm,
      ...(o.amount != null ? { amount: o.amount } : { quantity: o.quantity }),
    },
  };
}

/** Rechaza (422) órdenes en dólares por encima del tope. */
export function checkUsdLimit(option: Option): void {
  const amounts: Money[] = [option.amount];
  if (option.order?.type === "caucion") amounts.push({ currency: option.order.currency, amount: option.order.amount });
  for (const m of amounts) {
    if (m.currency !== "ARS" && m.amount > MAX_ORDER_USD) {
      throw new HttpError(
        422,
        `La orden es de ${m.currency} ${m.amount.toLocaleString("es-AR")} y el máximo por orden es USD ${MAX_ORDER_USD.toLocaleString("es-AR")}. Bajá el monto.`,
      );
    }
  }
}

function unwrap(res: unknown): Record<string, unknown> {
  const r = res && typeof res === "object" && "result" in res ? (res as { result: unknown }).result : res;
  return r && typeof r === "object" ? (r as Record<string, unknown>) : {};
}

function messagesOf(r: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of ["messages", "errors", "message", "error", "detail", "reason"]) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) out.push(v);
    else if (Array.isArray(v)) for (const x of v) out.push(typeof x === "string" ? x : (x as { message?: string })?.message ?? JSON.stringify(x));
  }
  return out;
}

function numberAt(r: Record<string, unknown>, keys: string[]): number | undefined {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (v && typeof v === "object") {
      const inner = (v as Record<string, unknown>).amount ?? (v as Record<string, unknown>).value;
      if (typeof inner === "number" && Number.isFinite(inner)) return inner;
    }
  }
  return undefined;
}

/** Costo informado por IOL; si no informa comisión, la estimada por el Recomendador. */
function costFrom(r: Record<string, unknown>, option: Option): ExecutionCost {
  const currency = option.amount.currency;
  const fees = numberAt(r, ["fees", "commission", "commissions", "estimated_fees", "total_fees"]) ?? option.fees.amount;
  const taxes = numberAt(r, ["taxes", "estimated_taxes", "total_taxes"]);
  const amount = option.amount.amount;
  const total = numberAt(r, ["total", "estimated_total", "total_cost", "estimated_cost"]) ?? amount + fees + (taxes ?? 0);
  return {
    amount: { currency, amount },
    fees: { currency, amount: fees },
    ...(taxes != null ? { taxes: { currency, amount: taxes } } : {}),
    total: { currency, amount: total },
  };
}

function isDdjjRequired(r: Record<string, unknown>): boolean {
  return r.requires_ddjj === true || r.status === "requires_ddjj";
}

interface PendingValidation {
  op: IolOperation;
  traceId: string;
  expiresAt: number;
}

interface PendingDdjj {
  traceId: string;
  what: string;
}

/** Errores del MCP → 502 con el mensaje de IOL. */
async function call(mcp: McpClient, tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    return unwrap(await mcp.callTool(tool, args));
  } catch (err) {
    throw new HttpError(502, `IOL no respondió a ${tool}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function mapState(raw: unknown): OrderState {
  const s = String(raw ?? "").toLowerCase();
  if (/parcial|partial/.test(s)) return "partially_filled";
  if (/terminad|ejecutad|filled|executed|complet|concertad/.test(s)) return "filled";
  if (/cancel|anulad/.test(s)) return "cancelled";
  if (/rechaz|reject|error|fall/.test(s)) return "rejected";
  return "pending";
}

function orderIdOf(r: Record<string, unknown>): string | undefined {
  for (const k of ["order_id", "orderId", "transaction_id", "id", "operation_id", "numero"]) {
    const v = r[k];
    if (typeof v === "number" || (typeof v === "string" && v)) return String(v);
  }
  return undefined;
}

/** Estado de una ejecución: guarda validaciones, DDJJ emitidas y órdenes enviadas. */
export class Executor {
  private readonly validations = new Map<string, PendingValidation>();
  private readonly ddjjRequests = new Map<string, PendingDdjj>();
  private readonly ddjjTokens = new Set<string>();
  /** Cauciones y FCI no tienen `get_order_status`: se responde con lo que dijo IOL al enviarlas. */
  private readonly nonOrders = new Map<string, OrderStatus>();

  constructor(
    private readonly mcp: McpClient,
    private readonly clock: () => number = Date.now,
  ) {}

  async validate(req: ExecuteValidateRequest): Promise<ExecuteValidateResponse> {
    const { option } = req;
    checkUsdLimit(option);
    const op = operationFor(option);
    const trace = startTrace("execute", option.traceId ? [option.traceId] : []);
    addStep(trace.id, "trigger", `Ejecutar: ${option.title}`, { kind: option.kind, operation: op });

    const args: Record<string, unknown> = { ...op.args };
    if (req.ddjjAcceptToken) {
      if (!this.ddjjTokens.has(req.ddjjAcceptToken)) throw new HttpError(400, "La DDJJ aceptada no es válida o ya se usó. Volvé a validar.");
      this.ddjjTokens.delete(req.ddjjAcceptToken);
      args.ddjj_accept_token = req.ddjjAcceptToken;
    }

    const tool = VALIDATE_TOOL[op.kind];
    const r = await call(this.mcp, tool, args);
    addStep(trace.id, "data", `IOL respondió ${tool}`, r);

    if (isDdjjRequired(r)) {
      if (req.ddjjAcceptToken) {
        addStep(trace.id, "validation", "IOL sigue pidiendo la DDJJ después de aceptarla", r);
        throw new HttpError(422, `IOL sigue pidiendo la declaración jurada: ${messagesOf(r).join(" ") || "sin detalle"}`);
      }
      const ddjjArgs =
        op.kind === "order"
          ? { asset: op.args.asset, market: op.args.market, side: op.args.side }
          : op.kind === "fci"
            ? { asset: op.args.asset, market: "BCBA", side: "buy" }
            : undefined;
      if (!ddjjArgs) throw new HttpError(502, "IOL pidió una DDJJ para una caución y no hay cómo obtenerla");
      const d = await call(this.mcp, "get_ddjj", ddjjArgs);
      const requestToken = typeof d.request_token === "string" ? d.request_token : undefined;
      if (!requestToken) throw new HttpError(502, "IOL pidió una DDJJ pero get_ddjj no devolvió request_token");
      const url = [d.url, d.link, d.ddjj_url, d.document_url].find((v): v is string => typeof v === "string" && v.length > 0);
      const title = typeof d.title === "string" && d.title ? d.title : `Declaración jurada para operar ${ddjjArgs.asset}`;
      const text =
        [d.text, d.content, d.description, d.message].find((v): v is string => typeof v === "string" && v.length > 0) ??
        "IOL pide que leas y aceptes esta declaración jurada antes de operar. Tiene efecto legal." + (url ? " Leé el texto completo en el link." : "");
      this.ddjjRequests.set(requestToken, { traceId: trace.id, what: ddjjArgs.asset });
      addStep(trace.id, "validation", "IOL pide una declaración jurada antes de operar", { ...ddjjArgs, url });
      return { status: "requires_ddjj", ddjj: { requestToken, title, text, ...(url ? { url } : {}) }, traceId: trace.id };
    }

    const valid = r.valid !== false && r.status !== "invalid" && r.status !== "rejected" && r.status !== "error";
    const confirmationUrl = typeof r.confirmation_url === "string" ? r.confirmation_url : undefined;
    const validationId = typeof r.validation_id === "string" ? r.validation_id : undefined;
    if (!valid || (!confirmationUrl && !validationId)) {
      const msgs = messagesOf(r);
      addStep(trace.id, "validation", "IOL rechazó la operación", { messages: msgs });
      throw new HttpError(422, `IOL rechazó la operación: ${msgs.join(" ") || "sin detalle"}`);
    }

    const cost = costFrom(r, option);
    if (confirmationUrl) {
      addStep(trace.id, "validation", "Validada. Modo confirmar: el usuario confirma desde el link de IOL", { confirmationUrl, cost });
      return { status: "confirmation_url", confirmationUrl, cost, risks: option.risks, traceId: trace.id };
    }
    const ttl = typeof r.expires_in === "number" && r.expires_in > 0 ? r.expires_in * 1000 : DEFAULT_VALIDATION_TTL_MS;
    this.validations.set(validationId!, { op, traceId: trace.id, expiresAt: this.clock() + ttl });
    addStep(trace.id, "validation", "Validada por IOL", { validationId, cost });
    return { status: "ok", validationId: validationId!, cost, risks: option.risks, traceId: trace.id };
  }

  /** Solo con `accepted: true` (el usuario tocó «Acepto» en la UI) se llama a `accept_ddjj`. */
  async acceptDdjj(req: AcceptDdjjRequest): Promise<AcceptDdjjResponse> {
    if (req.accepted !== true) throw new HttpError(400, "La declaración jurada solo se acepta con el sí explícito del usuario");
    const pending = this.ddjjRequests.get(req.requestToken);
    if (!pending) throw new HttpError(409, "La declaración jurada no existe o ya se usó. Volvé a validar.");
    this.ddjjRequests.delete(req.requestToken);
    const r = await call(this.mcp, "accept_ddjj", { request_token: req.requestToken });
    const token = [r.ddjj_accept_token, r.accept_token, r.token].find((v): v is string => typeof v === "string" && v.length > 0);
    if (!token) throw new HttpError(502, "IOL no devolvió el token de la declaración jurada");
    this.ddjjTokens.add(token);
    addStep(pending.traceId, "confirmation", "El usuario aceptó la declaración jurada", {
      by: "El usuario, desde la app",
      how: "Leyó la declaración y tocó «Acepto»",
      at: now(),
      what: `la declaración jurada para operar ${pending.what}`,
    });
    return { ddjjAcceptToken: token };
  }

  /** `place_*` solo con una validación vigente; el `validation_id` se consume. */
  async confirm(req: ExecuteConfirmRequest): Promise<ExecuteConfirmResponse> {
    const v = this.validations.get(req.validationId);
    if (!v) throw new HttpError(409, "Validación inexistente o ya usada. Volvé a validar.");
    this.validations.delete(req.validationId);
    if (v.expiresAt <= this.clock()) throw new HttpError(409, "La validación venció. Volvé a validar para ver el costo actualizado.");
    const traceId = v.traceId;
    addStep(traceId, "confirmation", "El usuario confirmó la operación");

    const tool = PLACE_TOOL[v.op.kind];
    const r = await call(this.mcp, tool, { ...v.op.args, validation_id: req.validationId });
    const orderId = orderIdOf(r);
    const failed = r.success === false || r.valid === false || /rechaz|reject|error/i.test(String(r.status ?? ""));
    if (failed || !orderId) {
      const msgs = messagesOf(r);
      addStep(traceId, "outcome", `IOL no aceptó ${tool}`, r);
      throw new HttpError(failed ? 422 : 502, `IOL no aceptó la operación: ${msgs.join(" ") || "no devolvió número de orden"}`);
    }
    let status: OrderStatus;
    if (v.op.kind === "order") {
      status = { orderId, state: mapState(r.status ?? r.state), updatedAt: now() };
    } else {
      // get_order_status solo cubre compras/ventas: caución y FCI quedan registradas con lo que dijo IOL.
      const label = v.op.kind === "caucion" ? "La caución" : "La suscripción al FCI";
      status = { orderId, state: r.status || r.state ? mapState(r.status ?? r.state) : "filled", detail: `${label} quedó registrada en IOL con el número ${orderId}.`, updatedAt: now() };
      this.nonOrders.set(orderId, status);
    }
    addStep(traceId, "outcome", `Orden ${orderId} enviada a IOL (${tool})`, { status, iol: r });
    return { orderId, status, traceId };
  }

  async status(orderId: string): Promise<OrderStatus> {
    const known = this.nonOrders.get(orderId);
    if (known) return { ...known, updatedAt: now() };
    const n = Number(orderId);
    if (!Number.isInteger(n) || n <= 0) throw new HttpError(404, `Orden ${orderId} no encontrada`);
    const r = await call(this.mcp, "get_order_status", { order_id: n });
    const state = mapState(r.status ?? r.state ?? r.estado);
    const detail = [r.status_detail, r.detail, r.status, r.estado].find((x): x is string => typeof x === "string" && x.length > 0);
    return { orderId, state, ...(detail ? { detail } : {}), updatedAt: now() };
  }
}
