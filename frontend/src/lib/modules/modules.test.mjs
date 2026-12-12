// Módulos del Auto inversor (#94), sin dependencias:
//   node --test src/lib/modules/modules.test.mjs
// Node 23.6+ importa el .ts directo (type stripping).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateGuardian,
  guardPrice,
  guardsFor,
  guardianSellOption,
  guardianTraceRequest,
  liveTriggerArgs,
  withQuotes,
} from "./guardian.ts";
import { collectionTraceRequest, totalEstimated, upcomingCollections, withoutCollections } from "./collections.ts";
import { insuranceOption, insuranceTraceRequest, suggestProtectivePut } from "./insurance.ts";

const ggal = { symbol: "GGAL", description: "Galicia", assetType: "accion", quantity: 100, price: 4500, averageEntryPrice: 5000 };
const ypf = { symbol: "YPFD", description: "YPF", assetType: "accion", quantity: 10, price: 6000, averageEntryPrice: 5000 };
const al30 = { symbol: "AL30", description: "Bono", assetType: "bono", quantity: 1000, price: 840, averageEntryPrice: 844 };

// ---------- Guardián SL/TP ----------

test("guardián: stop-loss salta cuando la caída llega al umbral", () => {
  const [alert, ...rest] = evaluateGuardian([ggal], [{ symbol: "GGAL", stopLossPct: 0.1, takeProfitPct: 0.2 }]);
  assert.equal(rest.length, 0);
  assert.equal(alert.trigger, "stop_loss");
  assert.ok(Math.abs(alert.changePct + 0.1) < 1e-9);
  assert.equal(alert.triggerPrice, 4500);
  assert.equal(alert.proceeds, 450_000);
});

test("guardián: take-profit salta con la suba; sin umbral o sin llegar, nada", () => {
  const alerts = evaluateGuardian([ggal, ypf], [{ symbol: "GGAL", stopLossPct: 0.15 }, { symbol: "YPFD", takeProfitPct: 0.2 }]);
  assert.deepEqual(alerts.map((a) => [a.symbol, a.trigger]), [["YPFD", "take_profit"]]);
  assert.deepEqual(evaluateGuardian([ggal], [{ symbol: "GGAL" }]), []);
  assert.deepEqual(evaluateGuardian([ggal], [{ symbol: "GGAL", stopLossPct: 0, takeProfitPct: -1 }]), []);
});

test("guardián: reglas de activos que no tenés se ignoran; ordena por la variación más extrema", () => {
  const alerts = evaluateGuardian(
    [ggal, ypf],
    [{ symbol: "PAMP", stopLossPct: 0.01 }, { symbol: "GGAL", stopLossPct: 0.05 }, { symbol: "YPFD", takeProfitPct: 0.05 }],
  );
  assert.deepEqual(alerts.map((a) => a.symbol), ["YPFD", "GGAL"]);
});

test("guardián: con el precio real de IOL salta el stop-loss aunque la cartera diga otra cosa", () => {
  // La cartera trae un precio viejo (sin caída); IOL cotiza GGAL 12 % abajo de la compra.
  const stale = { ...ggal, price: 5000 };
  const rules = [{ symbol: "GGAL", stopLossPct: 0.1, takeProfitPct: 0.2 }];
  assert.deepEqual(evaluateGuardian([stale], rules), []);
  const live = withQuotes([stale], [{ symbol: "GGAL", price: 4400, variationPct: -3.2, time: "2026-12-12T15:00:00-03:00" }]);
  const [alert] = evaluateGuardian(live, rules);
  assert.equal(alert.trigger, "stop_loss");
  assert.equal(alert.price, 4400);
  assert.equal(alert.proceeds, 440_000);
  assert.equal(stale.price, 5000, "no toca la posición original");
});

test("guardián: sin cotización (o cotización inválida) queda el precio de la cartera", () => {
  const live = withQuotes([ggal, ypf], [{ symbol: "ypfd", price: 6100, variationPct: null, time: null }, { symbol: "GGAL", price: 0, variationPct: null, time: null }]);
  assert.equal(live[0].price, ggal.price);
  assert.equal(live[1].price, 6100);
  const [tp] = evaluateGuardian(live, [{ symbol: "YPFD", takeProfitPct: 0.2 }]);
  assert.equal(tp.trigger, "take_profit");
});

test("guardián: precio de los SL/TP armados en IOL y filtro por activo", () => {
  const sl = { id: "1", symbol: "GGAL", type: "stop_loss", condition: "price", triggerPrice: 4460, referencePrice: null, quantity: 100, enabled: true };
  const tpPct = { id: "2", symbol: "YPFD", type: "take_profit", condition: "percent", triggerPrice: 15, referencePrice: 5000, quantity: 85, enabled: true };
  const slPct = { ...tpPct, id: "3", type: "stop_loss", triggerPrice: 10 };
  const off = { ...sl, id: "4", enabled: false };
  assert.equal(guardPrice(sl), 4460);
  assert.ok(Math.abs(guardPrice(tpPct) - 5750) < 1e-9);
  assert.ok(Math.abs(guardPrice(slPct) - 4500) < 1e-9);
  assert.equal(guardPrice({ ...tpPct, referencePrice: null }), null);
  assert.deepEqual(guardsFor("ggal", [sl, tpPct, off]).map((g) => g.id), ["1"]);
});

test("guardián: propone una venta (nunca compra) por toda la tenencia, enlazada a la traza", () => {
  const [alert] = evaluateGuardian([ggal], [{ symbol: "GGAL", stopLossPct: 0.1 }]);
  const opt = guardianSellOption(alert, ggal, "trace-1", null);
  assert.equal(opt.order.side, "sell");
  assert.equal(opt.order.quantity, 100);
  assert.equal(opt.kind, "accion");
  assert.equal(opt.traceId, "trace-1");
  assert.ok(opt.netResult.amount < 0, "vender en stop-loss realiza la pérdida");
  // Sin comisión medida en la cuenta no se inventa una: queda para la validación de IOL.
  assert.equal(opt.fees.amount, 0);
  assert.match(opt.explanation, /la informa IOL al validar/);
});

test("guardián: con la comisión que IOL cobró en la cuenta, la descuenta de la venta", () => {
  const [alert] = evaluateGuardian([ggal], [{ symbol: "GGAL", stopLossPct: 0.1 }]);
  const opt = guardianSellOption(alert, ggal, "trace-1", 0.005);
  assert.equal(opt.fees.amount, 450_000 * 0.005);
  assert.equal(opt.finalAmount.amount, 450_000 - 2_250);
});

test("guardián: la traza arranca con el disparador SL/TP y nombra el camino en vivo", () => {
  const rule = { symbol: "GGAL", stopLossPct: 0.1, takeProfitPct: 0.2 };
  const [alert] = evaluateGuardian([ggal], [rule]);
  const req = guardianTraceRequest(alert, ggal, rule, "agresivo");
  assert.equal(req.module, "guardian");
  assert.match(req.trigger, /^Stop-loss de GGAL/);
  assert.ok(req.reasoning.some((r) => r.includes("create_stop_loss_or_take_profit")));
  assert.equal(req.alternatives.filter((a) => a.verdict === "elegida").length, 1);
  assert.deepEqual(liveTriggerArgs(rule, ggal, "stop_loss"), {
    asset: "GGAL",
    market: "BCBA",
    type: "stop_loss",
    condition: "percent",
    trigger_price: 10,
    reference_price: 5000,
    quantity: 100,
    order_type: "market",
  });
});

// ---------- Calendario de cobros ----------

const events = [
  { symbol: "AL30", type: "cupon", paymentDate: "2027-01-11", amountPerUnit: 4, source: "prospecto" },
  { symbol: "AL30", type: "amortizacion", paymentDate: "2027-01-11", amountPerUnit: 130, source: "prospecto" },
  { symbol: "AL30", type: "cupon", paymentDate: "2026-07-09", amountPerUnit: 4, source: "prospecto" },
  { symbol: "S29E7", type: "vencimiento", paymentDate: "2027-01-29", source: "prospecto" },
  { symbol: "GD30", type: "cupon", paymentDate: "2027-01-09", amountPerUnit: 5, source: "prospecto" },
];

test("cobros: solo lo que tenés y lo que todavía no pasó, del más cercano al más lejano", () => {
  const s29 = { ...al30, symbol: "S29E7", quantity: 7000 };
  const items = upcomingCollections([al30, s29, ggal], events, "2026-12-12");
  assert.deepEqual(
    items.map((i) => [i.symbol, i.type, i.daysUntil]),
    [["AL30", "amortizacion", 30], ["AL30", "cupon", 30], ["S29E7", "vencimiento", 48]],
  );
  assert.equal(items[0].estimatedAmount, 130_000);
  assert.equal(items[2].estimatedAmount, undefined);
  assert.equal(totalEstimated(items), 134_000);
  assert.deepEqual(withoutCollections([al30, s29, ggal], items).map((p) => p.symbol), ["GGAL"]);
});

test("cobros: la traza marca como elegido el cobro que el usuario quiso planear", () => {
  const items = upcomingCollections([al30], events, "2026-12-12");
  const req = collectionTraceRequest(items[1], items, "moderado");
  assert.equal(req.module, "cobros");
  assert.match(req.trigger, /cobro de cupón de AL30 del 11\/01\/2027/);
  assert.deepEqual(req.data.tools, ["get_portfolio", "get_next_corporate_events"]);
  assert.deepEqual(req.alternatives.map((a) => a.verdict), ["posible", "elegida"]);
});

// ---------- Seguro con opciones ----------

const spot = { ...ggal, price: 4981.87 };
/** Acciones por contrato que informa IOL para la serie (en la app, `GET /reference/contract/:symbol`). */
const LOT = 100;
const puts = [
  { symbol: "GFGV4800DI", underlying: "GGAL", strike: 4800, expiration: "2026-12-18", ask: 29, delta: -0.2 },
  { symbol: "GFGV4400FE", underlying: "GGAL", strike: 4400, expiration: "2027-02-19", ask: 91.938, delta: -0.16 },
  { symbol: "GFGV4600FE", underlying: "GGAL", strike: 4600, expiration: "2027-02-19", ask: 134.265, delta: -0.22 },
  { symbol: "GFGV4800FE", underlying: "GGAL", strike: 4800, expiration: "2027-02-19", ask: 191.219, delta: -0.29 },
  { symbol: "GFGV5000FE", underlying: "GGAL", strike: 5000, expiration: "2027-02-19", ask: 263.981, delta: -0.37 },
];

test("seguro: elige el vencimiento de 30+ días y el ejercicio más alto debajo del 93 %", () => {
  const s = suggestProtectivePut(spot, puts, "2026-12-12", LOT);
  assert.equal(s.put.symbol, "GFGV4600FE");
  assert.equal(s.contracts, 1);
  assert.ok(Math.abs(s.premium - 13_426.5) < 1e-6);
  assert.ok(Math.abs(s.maxLoss - ((4981.87 - 4600) * 100 + 13_426.5)) < 1e-6);
  assert.deepEqual(s.considered.map((p) => p.symbol), ["GFGV4800FE", "GFGV4600FE", "GFGV4400FE"]);
});

test("seguro: sin un contrato entero o sin puts con precio, no hay sugerencia", () => {
  assert.equal(suggestProtectivePut({ ...spot, quantity: 99 }, puts, "2026-12-12", LOT), null);
  assert.equal(suggestProtectivePut(spot, puts.map((p) => ({ ...p, ask: null })), "2026-12-12", LOT), null);
  assert.equal(suggestProtectivePut(spot, puts.slice(0, 1), "2026-12-12", LOT), null);
  assert.equal(suggestProtectivePut(spot, puts, "2026-12-12", 0), null, "sin tamaño de contrato de IOL no hay cálculo");
});

test("seguro: la orden es una compra de put en BYMA (lo único que la política permite en opciones)", () => {
  const s = suggestProtectivePut(spot, puts, "2026-12-12", LOT);
  const opt = insuranceOption(s, "trace-2", null);
  assert.equal(opt.kind, "opcion");
  assert.deepEqual(opt.order, { type: "order", symbol: "GFGV4600FE", market: "BCBA", side: "buy", quantity: 1, settlementTerm: "t0" });
  assert.match(opt.order.symbol, /^[A-Z]{3}V\d/);
  const req = insuranceTraceRequest(spot, s, "agresivo");
  assert.equal(req.module, "seguro");
  assert.deepEqual(req.data.tools, ["get_portfolio", "get_options_chain", "get_asset_quote"]);
  assert.equal(req.alternatives.find((a) => a.verdict === "elegida").label.startsWith("GFGV4600FE"), true);
});

test("seguro: el tamaño del contrato que informa IOL cambia contratos y prima", () => {
  const s = suggestProtectivePut({ ...spot, quantity: 100 }, puts, "2026-12-12", 50);
  assert.equal(s.contracts, 2);
  assert.equal(s.contractSize, 50);
  assert.ok(Math.abs(s.premium - 134.265 * 50 * 2) < 1e-6);
  const opt = insuranceOption(s, "trace-3", 0.01);
  assert.ok(Math.abs(opt.fees.amount - s.premium * 0.01) < 1e-6);
});
