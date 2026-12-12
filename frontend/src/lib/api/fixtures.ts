/**
 * Datos de prueba para el modo mock.
 *
 * Los precios y tasas salen de consultas reales al simulador del 12/12/2026
 * (caución 20% TNA, LECAP T15E7 y S29E7, MEP de get_portfolio). Comisiones e
 * impactos de cartera, salvo GGAL en PASO 2019, son ilustrativos.
 */
import type { CrisisAnalog, Option, PositionImpact } from "@/lib/contracts";

export const MOCK_MEP = 1642.48;
export const MOCK_AS_OF = "2026-12-12T12:54:45-03:00";

export const MOCK_BALANCE = { ars: 10_000_000, usd: 10_000 };

/** Opciones para $1.000.000 a 30 días. El mock las escala al monto pedido. */
export function mockOptions(amount: number, termDays: number, traceId: string): Option[] {
  const caucionFinal = amount * (1 + 0.2 * (termDays / 365));
  const caucionFees = amount * 0.0012;
  const lecapGross = amount * (161.103773 / 157.79);
  const lecapFees = amount * 0.0035;
  const usd = amount / MOCK_MEP;
  const mepFees = amount * 0.004;

  const caucionNet = caucionFinal - caucionFees;
  const lecapNet = lecapGross - lecapFees;

  return [
    {
      id: "opt-lecap-t15e7",
      kind: "lecap",
      instrument: "T15E7",
      title: "LECAP que vence el 15/01",
      amount: { currency: "ARS", amount },
      termDays: 32,
      finalAmount: { currency: "ARS", amount: lecapNet },
      netResult: { currency: "ARS", amount: lecapNet - amount },
      tna: 0.2394,
      fees: { currency: "ARS", amount: lecapFees },
      riskLevel: "bajo",
      risks: ["Si la vendés antes del vencimiento, el precio puede ser menor."],
      explanation:
        "Es una letra del Tesoro a tasa fija: sabés hoy cuánto cobrás el 15/01. Rinde más que la caución para un plazo parecido.",
      breakevenMep: lecapNet / usd,
      order: { type: "order", symbol: "T15E7", market: "BCBA", side: "buy", amount, settlementTerm: "t1" },
      traceId,
    },
    {
      id: "opt-caucion",
      kind: "caucion",
      instrument: "Caución",
      title: "Caución colocadora, renovando cada día",
      amount: { currency: "ARS", amount },
      termDays,
      finalAmount: { currency: "ARS", amount: caucionNet },
      netResult: { currency: "ARS", amount: caucionNet - amount },
      tna: 0.2,
      fees: { currency: "ARS", amount: caucionFees },
      riskLevel: "bajo",
      risks: ["La tasa puede bajar en cada renovación."],
      explanation:
        "Prestás tus pesos por pocos días con garantía del mercado. Tenés la plata disponible enseguida, pero la tasa cambia todos los días.",
      breakevenMep: caucionNet / usd,
      order: { type: "caucion", currency: "ARS", amount, termDays: 1 },
      traceId,
    },
    {
      id: "opt-mep",
      kind: "mep",
      instrument: "AL30 → AL30D",
      title: "Pasar a dólar MEP",
      amount: { currency: "ARS", amount },
      termDays,
      finalAmount: { currency: "USD", amount: (amount - mepFees) / MOCK_MEP },
      netResult: { currency: "USD", amount: (amount - mepFees) / MOCK_MEP },
      fees: { currency: "ARS", amount: mepFees },
      riskLevel: "medio",
      risks: ["Si el dólar baja, perdés contra quedarte en pesos.", "Hay que firmar una declaración jurada."],
      explanation: `Comprás bonos AL30 en pesos y los vendés en dólares. Te protege si el dólar supera los $${Math.round(
        lecapNet / usd,
      ).toLocaleString("es-AR")} al vencimiento de la LECAP.`,
      order: { type: "order", symbol: "AL30", market: "BCBA", side: "buy", amount, settlementTerm: "t1" },
      traceId,
    },
  ];
}

/** Acciones que el mock reconoce en el texto ("compralo en GGAL", "comprá YPF"). */
export const MOCK_STOCKS = {
  GGAL: "Grupo Financiero Galicia",
  YPF: "YPF",
  BMA: "Banco Macro",
  PAMP: "Pampa Energía",
} as const;

export type MockStock = keyof typeof MOCK_STOCKS;

/** La primera acción conocida que nombra el texto, sin importar mayúsculas. */
export function findMockStock(text: string): MockStock | undefined {
  const words = text.toUpperCase().split(/[^A-Z0-9]+/);
  return (Object.keys(MOCK_STOCKS) as MockStock[]).find((symbol) => words.includes(symbol));
}

/**
 * Compra de una acción del panel líder. No tiene rendimiento conocido: el resultado
 * neto que se muestra es solo la comisión, porque el precio al final del plazo no se sabe.
 */
export function mockEquityOption(symbol: MockStock, amount: number, termDays: number, traceId: string): Option {
  const fees = amount * 0.006;
  const name = MOCK_STOCKS[symbol];
  return {
    id: `opt-accion-${symbol.toLowerCase()}`,
    kind: "accion",
    instrument: symbol,
    title: `Comprar acciones de ${name}`,
    amount: { currency: "ARS", amount },
    termDays,
    finalAmount: { currency: "ARS", amount: amount - fees },
    netResult: { currency: "ARS", amount: -fees },
    fees: { currency: "ARS", amount: fees },
    riskLevel: "alto",
    risks: [
      "El precio de una acción puede caer mucho en pocos días: en las PASO 2019 GGAL perdió 47% en un día.",
      "No hay rendimiento asegurado: al final del plazo podés tener menos plata que hoy.",
      "Si necesitás la plata en una mala semana, vas a tener que vender en pérdida.",
    ],
    explanation: `Comprás acciones de ${name} en BYMA. El monto final que ves es sin contar la suba o la baja del precio, que no se puede saber: solo descuenta la comisión.`,
    order: { type: "order", symbol, market: "BCBA", side: "buy", amount, settlementTerm: "t1" },
    traceId,
  };
}

export const MOCK_ANALOG_PASO: CrisisAnalog = {
  id: "paso-2019",
  name: "PASO 2019",
  date: "2019-08-12",
  reason:
    "El titular habla de un resultado electoral que sorprende al mercado. El caso más parecido del catálogo son las PASO de 2019.",
};

export const MOCK_IMPACTS_PASO: PositionImpact[] = [
  { label: "Grupo Financiero Galicia", symbol: "GGAL", assetClass: "Bancos", shockPct: -0.4706, impact: { currency: "ARS", amount: -941_200 } },
  { label: "Banco Macro", symbol: "BMA", assetClass: "Bancos", shockPct: -0.45, impact: { currency: "ARS", amount: -675_000 } },
  { label: "YPF", symbol: "YPF", assetClass: "Energía", shockPct: -0.3, impact: { currency: "ARS", amount: -300_000 } },
  { label: "Bono AL30", symbol: "AL30", assetClass: "Bonos en dólares", shockPct: -0.25, impact: { currency: "ARS", amount: -250_000 }, proxy: true },
  { label: "Dólares en cuenta", assetClass: "Dólar", shockPct: 0.25, impact: { currency: "ARS", amount: 410_620 } },
];
