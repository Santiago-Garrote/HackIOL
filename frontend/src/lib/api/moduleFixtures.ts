/**
 * Datos de prueba de los módulos del Auto inversor (#94).
 *
 * Tenencias, precios y puts salen de consultas reales al simulador del 12/12/2026
 * (`get_portfolio`, `get_options_chain` de GGAL). `get_next_corporate_events` no
 * devolvió fechas para GGAL ni AL30, así que los cobros salen de los prospectos:
 * AL30 y AL29D pagan el 9 de enero (pasa al lunes 11 por fin de semana), las letras
 * pagan al vencimiento. Los montos de bonos en dólares están pasados a pesos al MEP.
 */
import type { CorporateEvent, IolGuard, Position, PutQuote } from "@/lib/modules/types";
import { MOCK_MEP } from "./fixtures";

export const MOCK_TODAY = "2026-12-12";

export const MOCK_POSITIONS: Position[] = [
  { symbol: "GGAL", description: "Grupo Financiero Galicia", assetType: "accion", quantity: 100, price: 4981.87, averageEntryPrice: 4958.02 },
  { symbol: "BMA", description: "Banco Macro", assetType: "accion", quantity: 51, price: 9808.5, averageEntryPrice: 9683.48 },
  { symbol: "YPFD", description: "YPF", assetType: "accion", quantity: 85, price: 5865.2, averageEntryPrice: 5832.45 },
  { symbol: "PAMP", description: "Pampa Energía", assetType: "accion", quantity: 113, price: 4414.82, averageEntryPrice: 4406.77 },
  { symbol: "AL30", description: "Bono Rep. Argentina USD Step Up 2030", assetType: "bono", quantity: 829, price: 842.1676, averageEntryPrice: 844.136 },
  { symbol: "AL29D", description: "Bono Rep. Argentina USD 1 % 2029", assetType: "bono", quantity: 3840, price: 851.6564, averageEntryPrice: 850.8326 },
  { symbol: "S29E7", description: "LECAP 29/01/27", assetType: "letra", quantity: 7074, price: 1.0838, averageEntryPrice: 1.0817 },
  { symbol: "T30A7", description: "BONCAP 30/04/27", assetType: "letra", quantity: 44416, price: 1.4177, averageEntryPrice: 1.4167 },
];

const PROSPECTO = "prospecto (estimado al MEP de hoy)";

/** SL/TP ya armados en IOL, en modo mock (misma forma que `GET /modules/guards`). */
export const MOCK_GUARDS: IolGuard[] = [
  { id: "mock-1", symbol: "GGAL", type: "stop_loss", condition: "price", triggerPrice: 4460, referencePrice: 4958.02, quantity: 100, enabled: true },
];

export const MOCK_EVENTS: CorporateEvent[] = [
  // AL30: amortiza 8 % del valor original por semestre; cupón 0,75 % anual sobre el 64 % que queda.
  { symbol: "AL30", type: "amortizacion", paymentDate: "2027-01-11", amountPerUnit: 0.08 * MOCK_MEP, source: PROSPECTO },
  { symbol: "AL30", type: "cupon", paymentDate: "2027-01-11", amountPerUnit: 0.0024 * MOCK_MEP, source: PROSPECTO },
  // AL29: diez amortizaciones de 10 %; cupón 1 % anual sobre el 60 % que queda.
  { symbol: "AL29D", type: "amortizacion", paymentDate: "2027-01-11", amountPerUnit: 0.1 * MOCK_MEP, source: PROSPECTO },
  { symbol: "AL29D", type: "cupon", paymentDate: "2027-01-11", amountPerUnit: 0.003 * MOCK_MEP, source: PROSPECTO },
  { symbol: "S29E7", type: "vencimiento", paymentDate: "2027-01-29", source: "prospecto" },
  { symbol: "T30A7", type: "vencimiento", paymentDate: "2027-04-30", source: "prospecto" },
];

/** Puts de GGAL (ask y delta reales del simulador, 12/12/2026 15:20). */
export const MOCK_GGAL_PUTS: PutQuote[] = [
  { symbol: "GFGV4600DI", underlying: "GGAL", strike: 4600, expiration: "2026-12-18", ask: 7.931, delta: -0.0637 },
  { symbol: "GFGV4800DI", underlying: "GGAL", strike: 4800, expiration: "2026-12-18", ask: 29.066, delta: -0.2007 },
  { symbol: "GFGV4200FE", underlying: "GGAL", strike: 4200, expiration: "2027-02-19", ask: 54.192, delta: -0.107 },
  { symbol: "GFGV4400FE", underlying: "GGAL", strike: 4400, expiration: "2027-02-19", ask: 91.938, delta: -0.1614 },
  { symbol: "GFGV4600FE", underlying: "GGAL", strike: 4600, expiration: "2027-02-19", ask: 134.265, delta: -0.2199 },
  { symbol: "GFGV4800FE", underlying: "GGAL", strike: 4800, expiration: "2027-02-19", ask: 191.219, delta: -0.289 },
  { symbol: "GFGV5000FE", underlying: "GGAL", strike: 5000, expiration: "2027-02-19", ask: 263.981, delta: -0.366 },
];
