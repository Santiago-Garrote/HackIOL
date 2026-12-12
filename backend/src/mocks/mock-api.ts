/**
 * Respuestas simuladas para todas las rutas, portadas de `frontend/src/lib/api/mock.ts`
 * (sin las demoras). Guardan estado en memoria para que el flujo completo funcione:
 * la traza de `/recommend` se puede pedir. `/execute/*` ya no usa mocks: opera contra el MCP
 * (ver `execute/index.ts`).
 *
 * Nada de esto llama al MCP. Cada ruta reemplaza su mock cuando tenga la lógica real.
 */
import type {
  Balance,
  RecommendRequest,
  RecommendResponse,
  StressRequest,
  StressResponse,
} from "../contracts.js";
import { addStep, startTrace } from "../traces/store.js";
import { now } from "../util.js";
import { MOCK_ANALOG_PASO, MOCK_AS_OF, MOCK_BALANCE, MOCK_IMPACTS_PASO, MOCK_MEP, mockOptions } from "./fixtures.js";

const PORTFOLIO_VALUE = 26_424_797.89;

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
      noPrecedentReason: "No se encontró un antecedente histórico parecido a este titular (datos de ejemplo)",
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
