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
import { kv } from "../storage/kv.js";
import { addStep, startTrace } from "../traces/store.js";
import { now } from "../util.js";
import { FEE_UNKNOWN_PREFIX, hasUnknownFee } from "../recommender/options/fees.js";

/** Tope por orden de la competencia. */
export const MAX_ORDER_USD = 1_000;

/** Una operación concreta de IOL: los argumentos de `validate_*`, que se repiten en `place_*`. */
export type IolOperation =
  | { kind: "order"; args: { asset: string; market: string; side: "buy" | "sell"; type: "market"; settlement_term: "t0" | "t1"; amount?: number; quantity?: number } }
  | { kind: "caucion"; args: { caucion_type: "colocadora"; currency: "ARS" | "USD"; amount: number; days: number } }
  | { kind: "fci"; args: { asset: string; amount: number }; market: string };

const VALIDATE_TOOL = { order: "validate_order", caucion: "validate_caucion", fci: "validate_fci_subscription" } as const;
const PLACE_TOOL = { order: "place_order", caucion: "place_caucion", fci: "subscribe_fci" } as const;

/**
 * Traduce la `Option` del Recomendador a la operación de IOL, usando el `order` que ya calculó.
 * MEP: el Recomendador arma la compra del bono en pesos (primera pata); la venta de su especie `D` se hace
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
    return { kind: "fci", args: { asset: o.symbol, amount: o.amount }, market: o.market };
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
  const o = option.order;
  if (o?.type === "caucion") amounts.push({ currency: o.currency, amount: o.amount });
  // Una orden con monto en dólares (bono USD): `option.amount` está en pesos, el tope va contra la orden.
  else if (o?.type === "order" && o.amount != null) {
    const currency = o.currency ?? (option.kind === "bono_usd" ? "USD" : "ARS");
    amounts.push({ currency, amount: o.amount });
  }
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

/**
 * Costo informado por IOL. Si IOL no informa la comisión, va la del Recomendador solo si salió de IOL
 * (medida en órdenes reales de la cuenta); si allá también estaba sin informar, queda en 0 y `feeNote`
 * lo dice en los riesgos.
 */
function costFrom(r: Record<string, unknown>, option: Option): { cost: ExecutionCost; feeNote?: string } {
  const currency = option.amount.currency;
  const reported = numberAt(r, ["fees", "commission", "commissions", "estimated_fees", "total_fees"]);
  const unknown = reported == null && hasUnknownFee(option.risks);
  const fees = reported ?? (unknown ? 0 : option.fees.amount);
  const feeNote =
    reported != null
      ? undefined
      : unknown
        ? `${FEE_UNKNOWN_PREFIX}: IOL no la informó al validar y no hay órdenes de la cuenta para medirla; el total no la incluye.`
        : "IOL no informó la comisión al validar: la que se muestra es la tasa que IOL cobró en las últimas órdenes de la cuenta.";
  const taxes = numberAt(r, ["taxes", "estimated_taxes", "total_taxes"]);
  const amount = option.amount.amount;
  const total = numberAt(r, ["total", "estimated_total", "total_cost", "estimated_cost"]) ?? amount + fees + (taxes ?? 0);
  return {
    cost: {
      amount: { currency, amount },
      fees: { currency, amount: fees },
      ...(taxes != null ? { taxes: { currency, amount: taxes } } : {}),
      total: { currency, amount: total },
    },
    ...(feeNote ? { feeNote } : {}),
  };
}

/** Vencimiento de la validación según IOL (`expires_in` en segundos o `expires_at`); `null` si no lo informa. */
function expiryFrom(r: Record<string, unknown>, nowMs: number): number | null {
  if (typeof r.expires_in === "number" && r.expires_in > 0) return nowMs + r.expires_in * 1000;
  const at = [r.expires_at, r.expiration, r.valid_until].find((v): v is string => typeof v === "string");
  const ms = at ? Date.parse(at) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

function isDdjjRequired(r: Record<string, unknown>): boolean {
  return r.requires_ddjj === true || r.status === "requires_ddjj";
}

interface PendingValidation {
  op: IolOperation;
  traceId: string;
  /** El vencimiento que informó IOL; `null` si no lo informó (entonces lo controla IOL al ejecutar). */
  expiresAt: number | null;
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

/**
 * Validaciones, DDJJ y estados viven en el KV (Azure Blob en producción), no en memoria del proceso:
 * así un reinicio o una segunda réplica no rompen validar → confirmar. El KV no borra, así que
 * "consumir" es reescribir la clave como usada.
 */
const NS = {
  validations: "exec-validations",
  ddjjRequests: "exec-ddjj-requests",
  ddjjTokens: "exec-ddjj-tokens",
  nonOrders: "exec-non-orders",
} as const;
type Used = { used: true };
const isUsed = (v: unknown): v is Used => !!v && typeof v === "object" && (v as Used).used === true;

async function take<T>(ns: string, key: string): Promise<T | undefined> {
  const v = await kv().get<T | Used>(ns, key);
  if (v === undefined || isUsed(v)) return undefined;
  await kv().put(ns, key, { used: true });
  return v as T;
}

/** Estado de una ejecución: guarda validaciones, DDJJ emitidas y órdenes enviadas (en el KV). */
export class Executor {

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
      if (!(await take<{ token: true }>(NS.ddjjTokens, req.ddjjAcceptToken)))
        throw new HttpError(400, "La DDJJ aceptada no es válida o ya se usó. Volvé a validar.");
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
            ? { asset: op.args.asset, market: op.market, side: "buy" }
            : undefined;
      if (!ddjjArgs) throw new HttpError(502, "IOL pidió una DDJJ para una caución y no hay cómo obtenerla");
      const d = await call(this.mcp, "get_ddjj", ddjjArgs);
      const requestToken = typeof d.request_token === "string" ? d.request_token : undefined;
      if (!requestToken) throw new HttpError(502, "IOL pidió una DDJJ pero get_ddjj no devolvió request_token");
      const url = [d.url, d.link, d.ddjj_url, d.document_url].find((v): v is string => typeof v === "string" && v.length > 0);
      const title = typeof d.title === "string" && d.title ? d.title : `Declaración jurada para operar ${ddjjArgs.asset}`;
      const iolText = [d.text, d.content, d.description, d.message].find((v): v is string => typeof v === "string" && v.length > 0);
      // Nunca se inventa el texto de una DDJJ: si IOL no da ni el texto ni el link, no hay nada que aceptar.
      if (!iolText && !url) throw new HttpError(502, "IOL pidió una DDJJ pero get_ddjj no devolvió su texto ni el link para leerla");
      const text = iolText ?? "IOL no mandó el texto de la declaración jurada en la respuesta: leelo completo en el link de IOL antes de aceptar.";
      await kv().put(NS.ddjjRequests, requestToken, { traceId: trace.id, what: ddjjArgs.asset } satisfies PendingDdjj);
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

    const { cost, feeNote } = costFrom(r, option);
    const risks = feeNote ? [...option.risks.filter((x) => !x.startsWith(FEE_UNKNOWN_PREFIX)), feeNote] : option.risks;
    if (confirmationUrl) {
      addStep(trace.id, "validation", "Validada. Modo confirmar: el usuario confirma desde el link de IOL", { confirmationUrl, cost, feeNote });
      return { status: "confirmation_url", confirmationUrl, cost, risks, traceId: trace.id };
    }
    const expiresAt = expiryFrom(r, this.clock());
    await kv().put(NS.validations, validationId!, { op, traceId: trace.id, expiresAt } satisfies PendingValidation);
    addStep(trace.id, "validation", "Validada por IOL", {
      validationId,
      cost,
      feeNote,
      expiresAt: expiresAt != null ? new Date(expiresAt).toISOString() : "IOL no informó el vencimiento: lo controla IOL al ejecutar",
    });
    return { status: "ok", validationId: validationId!, cost, risks, traceId: trace.id };
  }

  /** Solo con `accepted: true` (el usuario tocó «Acepto» en la UI) se llama a `accept_ddjj`. */
  async acceptDdjj(req: AcceptDdjjRequest): Promise<AcceptDdjjResponse> {
    if (req.accepted !== true) throw new HttpError(400, "La declaración jurada solo se acepta con el sí explícito del usuario");
    const pending = await take<PendingDdjj>(NS.ddjjRequests, req.requestToken);
    if (!pending) throw new HttpError(409, "La declaración jurada no existe o ya se usó. Volvé a validar.");
    const r = await call(this.mcp, "accept_ddjj", { request_token: req.requestToken });
    const token = [r.ddjj_accept_token, r.accept_token, r.token].find((v): v is string => typeof v === "string" && v.length > 0);
    if (!token) throw new HttpError(502, "IOL no devolvió el token de la declaración jurada");
    await kv().put(NS.ddjjTokens, token, { token: true });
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
    const v = await take<PendingValidation>(NS.validations, req.validationId);
    if (!v) throw new HttpError(409, "Validación inexistente o ya usada. Volvé a validar.");
    if (v.expiresAt != null && v.expiresAt <= this.clock()) throw new HttpError(409, "La validación venció. Volvé a validar para ver el costo actualizado.");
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
      // Caución y FCI: si IOL no dice el estado al enviarla, se pregunta; si tampoco lo dice, queda
      // "pending" (no se inventa "filled").
      const label = v.op.kind === "caucion" ? "La caución" : "La suscripción al FCI";
      const reported = r.status ?? r.state;
      const queried = reported ? undefined : await this.queryStatus(orderId);
      status = reported
        ? { orderId, state: mapState(reported), detail: `${label} quedó registrada en IOL con el número ${orderId}.`, updatedAt: now() }
        : queried ?? {
            orderId,
            state: "pending",
            detail: `${label} quedó registrada en IOL con el número ${orderId}. IOL no informó todavía si se concretó.`,
            updatedAt: now(),
          };
      await kv().put(NS.nonOrders, orderId, status);
    }
    addStep(traceId, "outcome", `Orden ${orderId} enviada a IOL (${tool})`, { status, iol: r });
    return { orderId, status, traceId };
  }

  /** `get_order_status` sin tirar error: `undefined` si IOL no lo conoce o no responde. */
  private async queryStatus(orderId: string): Promise<OrderStatus | undefined> {
    const n = Number(orderId);
    if (!Number.isInteger(n) || n <= 0) return undefined;
    try {
      const r = unwrap(await this.mcp.callTool("get_order_status", { order_id: n }));
      const raw = r.status ?? r.state ?? r.estado;
      if (!raw) return undefined;
      const detail = [r.status_detail, r.detail, r.status, r.estado].find((x): x is string => typeof x === "string" && x.length > 0);
      return { orderId, state: mapState(raw), ...(detail ? { detail } : {}), updatedAt: now() };
    } catch {
      return undefined;
    }
  }

  async status(orderId: string): Promise<OrderStatus> {
    const known = await kv().get<OrderStatus>(NS.nonOrders, orderId);
    if (known) {
      if (known.state !== "pending") return { ...known, updatedAt: now() };
      const fresh = await this.queryStatus(orderId);
      if (fresh) await kv().put(NS.nonOrders, orderId, fresh);
      return fresh ?? { ...known, updatedAt: now() };
    }
    const n = Number(orderId);
    if (!Number.isInteger(n) || n <= 0) throw new HttpError(404, `Orden ${orderId} no encontrada`);
    const r = await call(this.mcp, "get_order_status", { order_id: n });
    const state = mapState(r.status ?? r.state ?? r.estado);
    const detail = [r.status_detail, r.detail, r.status, r.estado].find((x): x is string => typeof x === "string" && x.length > 0);
    return { orderId, state, ...(detail ? { detail } : {}), updatedAt: now() };
  }
}
