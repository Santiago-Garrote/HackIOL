/**
 * Fixtures de `Option` para la API mock. Escenario: $1.000.000 a 30 días.
 * Los números son ilustrativos, no vienen del simulador.
 */
import type { Option } from "./option";

const ars = (amount: number) => ({ currency: "ARS" as const, amount });
const usd = (amount: number) => ({ currency: "USD" as const, amount });

export const optionCaucion: Option = {
  id: "opt-caucion-30d",
  kind: "caucion",
  instrument: "Caución 30 días",
  title: "Caución a 30 días",
  amount: ars(1_000_000),
  termDays: 30,
  finalAmount: ars(1_018_500),
  netResult: ars(18_500),
  tna: 0.23,
  fees: ars(1_400),
  riskLevel: "bajo",
  risks: ["La plata queda inmovilizada hasta el vencimiento."],
  explanation:
    "Prestás tus pesos por 30 días con garantía y cobrás una tasa fija. Es la opción más simple y previsible.",
  order: { type: "caucion", currency: "ARS", amount: 1_000_000, termDays: 30 },
  traceId: "trace-rec-001",
};

export const optionLecap: Option = {
  id: "opt-lecap-s29e7",
  kind: "lecap",
  instrument: "S29E7",
  title: "LECAP S29E7",
  amount: ars(1_000_000),
  termDays: 30,
  finalAmount: ars(1_021_000),
  netResult: ars(21_000),
  tna: 0.26,
  fees: ars(3_000),
  riskLevel: "bajo",
  risks: [
    "Si vendés antes del vencimiento, el precio puede variar.",
    "Puede haber diferencia entre el plazo de la letra y el tuyo.",
  ],
  explanation:
    "Comprás una letra del Tesoro en pesos que paga un monto fijo al vencer. Suele rendir un poco más que la caución.",
  order: {
    type: "order",
    symbol: "S29E7",
    market: "BCBA",
    side: "buy",
    amount: 1_000_000,
    settlementTerm: "t1",
  },
  traceId: "trace-rec-001",
};

export const optionMep: Option = {
  id: "opt-mep-al30",
  kind: "mep",
  instrument: "AL30 → AL30D",
  title: "Pasar a dólares (MEP)",
  amount: ars(1_000_000),
  termDays: 30,
  finalAmount: usd(690),
  netResult: usd(690),
  fees: ars(6_000),
  riskLevel: "medio",
  risks: [
    "La ganancia en pesos depende de cómo se mueva el dólar.",
    "Comprás y vendés bonos: el precio puede moverse entre medio.",
  ],
  explanation:
    "Cambiás pesos por dólares comprando un bono en pesos y vendiéndolo en dólares. Conviene si el dólar sube más que la tasa en pesos.",
  breakevenMep: 1_480,
  order: {
    type: "order",
    symbol: "AL30",
    market: "BCBA",
    side: "buy",
    amount: 1_000_000,
    settlementTerm: "t1",
  },
  traceId: "trace-rec-001",
};

export const optionFixtures: Option[] = [optionCaucion, optionLecap, optionMep];
