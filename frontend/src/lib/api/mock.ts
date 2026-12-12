import type {
  ExecuteValidateRequest,
  ExecuteValidateResponse,
  Option,
  OrderStatus,
  Profile,
  RiskContext,
  Trace,
  TraceStep,
  TraceStepKind,
} from "@/lib/contracts";
import type { Api } from "./client";
import { readLocalRules, writeLocalRules } from "@/lib/localRules";
import { checkPolicy, PROFILE_ALLOW_LIST } from "@/lib/policy";
import { shockText } from "@/lib/riskContext";
import { formatARS, formatChange, formatMoney, formatQuote, formatUSD } from "@/lib/format";
import type { AlternativeItem, AlternativesDetail, ConfirmationDetail, ReasoningDetail } from "@/lib/traceDetail";
import type { ModuleTraceRequest } from "@/lib/modules/types";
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
const validations = new Map<string, { traceId: string; spendArs: number }>();
/** Nombre de la regla que abrió cada traza de regla (#93). */
const ruleByTrace = new Map<string, string>();
/** Pesos que ya se usaron en operaciones confirmadas: el saldo baja, como en IOL. */
let spentArs = 0;
const orders = new Map<string, { createdAt: number; traceId: string; outcomeLogged: boolean }>();
/** Traza de cada DDJJ pedida (por requestToken) y aceptada (por ddjjAcceptToken). */
const ddjjTraceByRequest = new Map<string, string>();
const ddjjTraceByAccept = new Map<string, string>();
/** Opciones que mostró cada recomendación, para armar las alternativas de la ejecución. */
const optionsByTrace = new Map<string, Option[]>();

function startTrace(kind: Trace["kind"], links: string[] = []): Trace {
  const trace: Trace = { id: newId("trace"), kind, createdAt: now(), links, steps: [] };
  traces.set(trace.id, trace);
  return trace;
}

/**
 * Enlaza dos trazas en los dos sentidos: así se puede seguir una decisión desde el
 * titular hasta la orden ejecutada, y volver (#87).
 */
function linkTraces(a: string, b: string) {
  const ta = traces.get(a);
  const tb = traces.get(b);
  if (!ta || !tb || a === b) return;
  if (!ta.links.includes(b)) ta.links.push(b);
  if (!tb.links.includes(a)) tb.links.push(a);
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

const hasStep = (traceId: string, step: TraceStepKind) => traces.get(traceId)?.steps.some((s) => s.step === step) ?? false;

/** Ganancia neta en una línea: "+$ 18.300 en 30 días" o "US$ 606 al final". */
function optionValue(o: Option): string {
  if (o.netResult.currency === "USD") return `${formatUSD(o.finalAmount.amount)} al final`;
  const net = o.netResult.amount;
  return `${net >= 0 ? "+" : ""}${formatARS(net)} en ${o.termDays} días`;
}

/**
 * Cada opción comparada contra la elegida, con el motivo de por qué quedó afuera.
 * `chosenWhy` explica la elegida (en el Recomendador, por qué la pusimos primera).
 */
function alternativesFor(options: Option[], chosen: Option, profile: Profile, chosenWhy: string): AlternativesDetail {
  const items = options.map((o): AlternativeItem => {
    const value = optionValue(o);
    if (o.id === chosen.id) return { label: o.title, value, verdict: "elegida", why: chosenWhy };
    const policy = checkPolicy(profile, o);
    if (!policy.allowed) return { label: o.title, value, verdict: "descartada", why: policy.reason };
    const risk = o.risks[0] ? ` ${o.risks[0]}` : "";
    if (o.netResult.currency === "USD") {
      const breakeven = chosen.breakevenMep ? ` el dólar pasa los ${formatQuote(chosen.breakevenMep)}` : " el dólar suba";
      return { label: o.title, value, verdict: "descartada", why: `Te deja dólares, no pesos: solo conviene si${breakeven}.${risk}` };
    }
    if (chosen.netResult.currency === "ARS") {
      const diff = chosen.netResult.amount - o.netResult.amount;
      if (diff > 0) {
        return { label: o.title, value, verdict: "descartada", why: `Te deja ${formatARS(diff)} menos que ${chosen.instrument}.${risk}` };
      }
    }
    return { label: o.title, value, verdict: "posible", why: `También servía, pero no fue la elegida.${risk}` };
  });
  return { options: items };
}

/**
 * Traza de una ejecución. Si viene con la DDJJ aceptada, sigue la misma traza que
 * pidió la DDJJ, así el pedido y la aceptación quedan en el mismo paso a paso.
 */
function startExecutionTrace(req: ExecuteValidateRequest): Trace {
  const previous = req.ddjjAcceptToken ? traces.get(ddjjTraceByAccept.get(req.ddjjAcceptToken) ?? "") : undefined;
  if (previous) return previous;
  const trace = startTrace("execute");
  // La ejecución enlaza a la recomendación y a todo lo que vino antes (el stress test).
  const origin = traces.get(req.option.traceId);
  const upstream = (origin?.links ?? []).filter((id) => traces.get(id)?.kind !== "execute");
  for (const id of [req.option.traceId, ...upstream]) linkTraces(trace.id, id);
  return trace;
}

/**
 * Datos, razonamiento, alternativas y decisión de una ejecución. Si la traza ya los
 * tiene (la retomamos después de la DDJJ), no se repiten.
 */
function logExecutionContext(traceId: string, req: ExecuteValidateRequest) {
  if (hasStep(traceId, "data")) return;
  const { option, profile } = req;
  const ruleName = ruleByTrace.get(option.traceId);
  if (ruleName) {
    addStep(traceId, "data", `Saldo y costos de ${option.instrument} consultados en IOL`, {
      tools: option.order.type === "caucion" ? ["get_balance", "get_caucion_rate"] : ["get_balance", "get_asset_quote"],
    });
    addStep(traceId, "reasoning", "Tu regla propuso la operación; seguimos el camino seguro", {
      steps: [
        `Tu regla «${ruleName}» se activó y propuso «${option.title}».`,
        `Antes de pedirle nada a IOL, chequeamos que tu perfil ${profile} permita ${option.instrument}.`,
        "Después le pedimos a IOL que valide la operación y nos diga costos y comisiones.",
        "Una regla nunca ejecuta sola: nada sale hasta que vos confirmes.",
      ],
    } satisfies ReasoningDetail);
    addStep(traceId, "decision", `Ejecutar: ${option.title}`, {
      why: `Lo propuso tu regla «${ruleName}». ${option.explanation}`,
    });
    return;
  }
  // Si la propuso un módulo del Auto inversor (guardián, cobros, seguro), lo decimos así y no como "Recomendador".
  const fromModule = traces.get(option.traceId)?.kind === "module";
  const origin = fromModule ? "a partir de la propuesta del Auto inversor" : "entre las opciones del Recomendador";
  addStep(traceId, "data", `Cotización y costos de ${option.instrument} consultados en IOL`, {
    tools: option.order.type === "caucion" ? ["get_caucion_rate", "get_balance"] : ["get_asset_quote", "get_balance"],
  });
  addStep(traceId, "reasoning", "Seguimos el camino seguro: perfil, validación de IOL y tu confirmación", {
    steps: [
      `Elegiste «${option.title}» ${origin}.`,
      `Antes de pedirle nada a IOL, chequeamos que tu perfil ${profile} permita ${option.instrument}.`,
      "Después le pedimos a IOL que valide la operación y nos diga costos y comisiones.",
      "Nada se ejecuta hasta que vos confirmes.",
    ],
  } satisfies ReasoningDetail);
  const options = optionsByTrace.get(option.traceId);
  if (options && options.length > 1) {
    addStep(
      traceId,
      "alternatives",
      `Elegiste esta entre ${options.length} opciones`,
      alternativesFor(options, option, profile, `La elegiste vos. ${option.explanation}`),
    );
  }
  addStep(traceId, "decision", `Ejecutar ${option.title} por ${formatMoney(option.amount)}`, {
    why: `La elegiste vos ${origin}.`,
  });
}

/**
 * Contexto de riesgo del stress test (#82, #84), como en el backend: cada opción dice qué
 * le pasaría si se repite el análogo. A diferencia del backend (que solo desempata), el
 * mock reordena por el shock para que en modo mock se vea el cambio. Con `noPrecedent`
 * solo lo aclara.
 */
function applyRiskContext(options: Option[], rc: RiskContext): Option[] {
  const shockOf = (o: Option) => rc.shocks[o.kind] ?? 0;
  const ranked = rc.noPrecedent
    ? options
    : options
        .map((option, index) => ({ option, index }))
        .sort((a, b) => shockOf(b.option) - shockOf(a.option) || a.index - b.index)
        .map(({ option }) => option);
  const movedUp = !rc.noPrecedent && ranked[0] !== options[0];
  return ranked.map((o, rank) => {
    const lines = [`Si se repite ${rc.analogName}, esta opción ${shockText(o.kind, rc)}.`];
    if (rc.noPrecedent) lines.push("Es solo una referencia: el stress test no encontró un precedente parecido.");
    else if (rank === 0 && movedUp) lines.push(`Por eso la subimos al primer lugar: es la que mejor aguanta ese escenario.`);
    return { ...o, risks: [...o.risks, lines[0]], explanation: [o.explanation, ...lines].join(" ") };
  });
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

/** Crisis del catálogo que el stress test compara con el titular. */
const CRISIS_CATALOG = [
  { id: "paso-2019", name: "PASO 2019", value: "Bancos −47 % en un día", whyNot: "" },
  {
    id: "corrida-2018",
    name: "Corrida cambiaria 2018",
    value: "Dólar +100 % en 5 meses",
    whyNot: "Fue una suba del dólar de varios meses, sin una elección de por medio.",
  },
  {
    id: "salida-cepo-2015",
    name: "Salida del cepo 2015",
    value: "Dólar oficial +40 % en un día",
    whyNot: "Fue un cambio de reglas anunciado de antemano, no una sorpresa.",
  },
  {
    id: "pandemia-2020",
    name: "Pandemia 2020",
    value: "Merval −40 % en un mes",
    whyNot: "Fue un golpe mundial, no algo que empezó en Argentina.",
  },
];

export const mockApi: Api = {
  async getBalance() {
    await delay(300);
    return { ...MOCK_BALANCE, ars: Math.max(0, MOCK_BALANCE.ars - spentArs), asOf: now() };
  },

  async recommend(req) {
    await delay();
    const { amount, termDays } = parseIntent(req.text);
    const trace = startTrace("recommend");
    const from = req.fromTraceId ? traces.get(req.fromTraceId) : undefined;
    if (from) linkTraces(trace.id, from.id);
    const fromStress = from?.kind === "stress";
    addStep(
      trace.id,
      "trigger",
      `Pedido del usuario: "${req.text}" (perfil ${req.profile})${fromStress ? ". Viene de un stress test." : ""}`,
    );
    addStep(trace.id, "data", "Tasas de caución, curva de LECAPs y dólar MEP consultados en IOL", {
      tools: ["get_caucion_rates", "get_yield_curve", "get_asset_quote"],
    });
    let options = mockOptions(amount, termDays, trace.id);
    // "compralo en GGAL": si el texto nombra una acción, va primera (y la política de perfil decide si se puede).
    const stock = findMockStock(req.text);
    if (stock) options.unshift(mockEquityOption(stock, amount, termDays, trace.id));
    const rc = req.riskContext;
    if (rc) options = applyRiskContext(options, rc);
    optionsByTrace.set(trace.id, options);
    // La que más deja dentro de lo que el perfil permite.
    const chosen = options.find((o) => checkPolicy(req.profile, o).allowed) ?? options[0];
    const reasoning: ReasoningDetail = {
      steps: [
        ...(fromStress
          ? ["Venís de un stress test: buscamos opciones que te cuiden la plata si se repite esa crisis."]
          : []),
        `Entendimos ${formatARS(amount)} por ${termDays} días, con perfil ${req.profile}.`,
        ...(rc
          ? [
              rc.noPrecedent
                ? `Escenario del stress test: ${rc.analogName}. No hay un precedente parecido, así que no cambiamos el orden.`
                : `Escenario del stress test: ${rc.analogName}. Va primero la opción que mejor aguantaría si se repite.`,
            ]
          : []),
        ...(stock ? [`Nombraste ${stock}: la sumamos a la comparación, aunque no tiene rendimiento asegurado.`] : []),
        "Para cada opción calculamos cuánta plata te queda al final del plazo, ya descontadas las comisiones.",
        "Las ordenamos de la que más te deja a la que menos, y marcamos las que tu perfil no permite.",
        `La que más te deja dentro de tu perfil es: ${chosen.title}.`,
      ],
    };
    addStep(trace.id, "reasoning", `Comparamos cuánto te queda al final con cada opción, para tu perfil ${req.profile}`, reasoning);
    addStep(
      trace.id,
      "alternatives",
      `${options.length} opciones comparadas, ${options.length - 1} quedaron atrás`,
      alternativesFor(options, chosen, req.profile, `Es la que más te deja dentro de tu perfil. ${chosen.explanation}`),
    );
    addStep(trace.id, "decision", `Primera opción: ${chosen.title} (${optionValue(chosen)})`, { why: chosen.explanation });
    addStep(
      trace.id,
      "validation",
      `Perfil ${req.profile}: ${chosen.instrument} está permitido. IOL valida costos recién cuando elegís ejecutar.`,
      { profile: req.profile, allowList: PROFILE_ALLOW_LIST[req.profile] },
    );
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
      addStep(trace.id, "reasoning", "Ninguna crisis del catálogo se parece a este titular", {
        steps: [
          "Leímos el titular y buscamos qué tipo de evento describe.",
          "Lo comparamos con cada crisis argentina de nuestro catálogo.",
          "Ninguna se parece lo suficiente, así que no inventamos números.",
        ],
      } satisfies ReasoningDetail);
      addStep(trace.id, "alternatives", `${CRISIS_CATALOG.length} crisis miradas, ninguna encaja`, {
        options: CRISIS_CATALOG.map((c) => ({
          label: c.name,
          value: c.value,
          verdict: "descartada",
          why: "No se parece a lo que cuenta el titular.",
        })),
      } satisfies AlternativesDetail);
      addStep(trace.id, "decision", "Sin antecedentes: preferimos no mostrar números inventados");
      return {
        headline: req.headline,
        analog: null,
        noPrecedent: true,
        noPrecedentReason: "No se encontró un antecedente histórico parecido a este titular (datos de ejemplo)",
        impacts: [],
        total: { pct: 0, amount: { currency: "ARS", amount: 0 } },
        traceId: trace.id,
      };
    }
    addStep(trace.id, "data", "Tu cartera y los precios históricos de la ventana del evento", {
      tools: ["get_portfolio", "get_price_history"],
    });
    addStep(trace.id, "reasoning", `Crisis más parecida: ${MOCK_ANALOG_PASO.name}`, {
      steps: [
        "Leímos el titular: habla de un resultado electoral que sorprende al mercado.",
        `Buscamos en el catálogo la crisis más parecida: ${MOCK_ANALOG_PASO.name}.`,
        "Medimos cuánto se movió cada tipo de activo en esa ventana: los bancos cayeron 47 % en un día.",
        "Aplicamos esos movimientos a lo que tenés hoy. Para el AL30 usamos un bono equivalente, porque no existía en 2019.",
      ],
      analog: MOCK_ANALOG_PASO,
    });
    addStep(trace.id, "alternatives", `${CRISIS_CATALOG.length} crisis comparadas con el titular`, {
      options: CRISIS_CATALOG.map((c) =>
        c.id === MOCK_ANALOG_PASO.id
          ? { label: c.name, value: c.value, verdict: "elegida", why: MOCK_ANALOG_PASO.reason }
          : { label: c.name, value: c.value, verdict: "descartada", why: c.whyNot },
      ),
    } satisfies AlternativesDetail);
    const totalAmount = MOCK_IMPACTS_PASO.reduce((acc, i) => acc + i.impact.amount, 0);
    addStep(
      trace.id,
      "decision",
      `Si se repite ${MOCK_ANALOG_PASO.name}: ${formatARS(totalAmount)} (${formatChange(totalAmount / PORTFOLIO_VALUE)} de tu cartera)`,
      { why: "Sumamos el impacto de cada posición. Es lo que pasó en una situación parecida, no una predicción." },
    );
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
    const ruleName = ruleByTrace.get(req.option.traceId);
    addStep(trace.id, "trigger", ruleName ? `Regla «${ruleName}»: ${req.option.title}` : `Ejecutar: ${req.option.title}`);
    logExecutionContext(trace.id, req);
    // Política de perfil (#77): corre antes de cualquier validate_*. Si bloquea, a IOL no se le pide nada.
    const policy = checkPolicy(req.profile, req.option);
    if (!policy.allowed) {
      addStep(trace.id, "validation", `Bloqueado por el perfil ${req.profile}. No se le pidió nada a IOL.`, {
        profile: req.profile,
        kind: req.option.kind,
        allowList: PROFILE_ALLOW_LIST[req.profile],
        reason: policy.reason,
        blocked: true,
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
    validations.set(validationId, {
      traceId: trace.id,
      spendArs: req.option.amount.currency === "ARS" ? req.option.amount.amount : 0,
    });
    addStep(trace.id, "validation", "Validada por IOL", { validationId, cost });
    return { status: "ok", validationId, cost, risks: req.option.risks, traceId: trace.id };
  },

  async acceptDdjj(req) {
    await delay(300);
    const token = newId("ddjj-ok");
    acceptedDdjj.add(token);
    const traceId = ddjjTraceByRequest.get(req.requestToken) ?? req.traceId;
    ddjjTraceByAccept.set(token, traceId);
    addStep(traceId, "confirmation", "Aceptaste la declaración jurada", {
      by: "Vos, desde la app",
      how: "Leíste la declaración y tocaste «Acepto»",
      at: now(),
      what: "la declaración jurada para operar dólar MEP",
    } satisfies ConfirmationDetail);
    return { ddjjAcceptToken: token };
  },

  async confirmExecution(req) {
    await delay(600);
    const validation = validations.get(req.validationId);
    if (!validation) throw new Error("Validación inexistente o vencida");
    validations.delete(req.validationId);
    spentArs += validation.spendArs;
    addStep(req.traceId, "confirmation", "Confirmaste la operación", {
      by: "Vos, desde la app",
      how: "Viste costos y riesgos y tocaste «Confirmar»",
      at: now(),
      what: "la operación",
    } satisfies ConfirmationDetail);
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

  async fireRule(req) {
    await delay(300);
    const trace = startTrace("rule");
    ruleByTrace.set(trace.id, req.rule.name);
    addStep(trace.id, "trigger", `Regla: ${req.rule.name}`, { description: req.rule.description, ruleId: req.rule.id });
    addStep(trace.id, "data", `Saldo disponible: ${formatARS(req.balance.ars)} y ${formatUSD(req.balance.usd)}`, {
      tools: ["get_balance"],
      balance: req.balance,
    });
    addStep(trace.id, "reasoning", "Revisamos tu regla contra el saldo de la cuenta", { steps: req.steps } satisfies ReasoningDetail);
    const option: Option = { ...req.proposal, traceId: trace.id };
    addStep(trace.id, "decision", `Proponer: ${option.title}`, {
      why: "Es lo que pide tu regla con el saldo de hoy. La propuesta espera tu confirmación.",
    });
    const policy = checkPolicy(req.profile, option);
    addStep(
      trace.id,
      "validation",
      policy.allowed
        ? `Perfil ${req.profile}: ${option.instrument} está permitido. IOL valida costos recién cuando elegís ejecutar.`
        : `Bloqueado por el perfil ${req.profile}. No se le pidió nada a IOL.`,
      policy.allowed
        ? { profile: req.profile, allowList: PROFILE_ALLOW_LIST[req.profile] }
        : { profile: req.profile, allowList: PROFILE_ALLOW_LIST[req.profile], reason: policy.reason, blocked: true },
    );
    return { traceId: trace.id };
  },

  async getTrace(id) {
    await delay(200);
    const trace = traces.get(id);
    if (!trace) throw new Error(`Traza ${id} no encontrada`);
    return structuredClone(trace);
  },

  async listTraces() {
    await delay(200);
    return [...traces.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((t) => structuredClone(t));
  },

  async getRules() {
    return readLocalRules();
  },

  async saveRules(rules) {
    writeLocalRules(rules);
    return rules;
  },
};

/** Traza de un módulo del Auto inversor (#94): disparador, datos, razonamiento, alternativas y decisión. */
export function recordModuleTrace(req: ModuleTraceRequest): string {
  const trace = startTrace("module");
  addStep(trace.id, "trigger", req.trigger, { module: req.module, profile: req.profile });
  addStep(trace.id, "data", req.data.summary, { tools: req.data.tools });
  addStep(trace.id, "reasoning", req.reasoning[0] ?? "", { steps: req.reasoning } satisfies ReasoningDetail);
  if (req.alternatives?.length) {
    addStep(trace.id, "alternatives", `${req.alternatives.length} opciones miradas`, { options: req.alternatives } satisfies AlternativesDetail);
  }
  addStep(trace.id, "decision", req.decision.summary, { why: req.decision.why });
  return trace.id;
}
