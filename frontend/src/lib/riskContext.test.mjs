// Del Stress test al Recomendador (#84), sin dependencias:
//   node --test src/lib/riskContext.test.mjs
// Node 23.6+ importa el .ts directo (type stripping).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assetClassToKind,
  parseRiskContextParam,
  recommendHrefForStress,
  RISK_CONTEXT_PARAM,
  stressToRiskContext,
} from "./riskContext.ts";

/** Un stress test de ejemplo (PASO 2019 sobre una cartera chica). */
const stress = {
  headline: "Sorpresa en las PASO",
  analog: { id: "paso-2019", name: "PASO 2019", date: "2019-08-12", reason: "…" },
  noPrecedent: false,
  impacts: [
    { label: "Grupo Financiero Galicia", symbol: "GGAL", assetClass: "Bancos", shockPct: -0.4706, impact: { currency: "ARS", amount: -941_200 } },
    { label: "Banco Macro", symbol: "BMA", assetClass: "Bancos", shockPct: -0.45, impact: { currency: "ARS", amount: -675_000 } },
    { label: "YPF", symbol: "YPF", assetClass: "Energía", shockPct: -0.3, impact: { currency: "ARS", amount: -300_000 } },
    { label: "Bono AL30", symbol: "AL30", assetClass: "Bonos en dólares", shockPct: -0.25, impact: { currency: "ARS", amount: -250_000 }, proxy: true },
    { label: "Dólares en cuenta", assetClass: "Dólar", shockPct: 0.25, impact: { currency: "ARS", amount: 410_620 } },
  ],
  total: { pct: -0.07, amount: { currency: "ARS", amount: -1_755_580 } },
  traceId: "trace-abc",
};

test("arma el contexto con el análogo y el shock promedio por tipo de instrumento", () => {
  assert.deepEqual(stressToRiskContext(stress), {
    analogId: "paso-2019",
    analogName: "PASO 2019",
    noPrecedent: false,
    shocks: { accion: -0.4069, bono_usd: -0.25, mep: 0.25 },
  });
});

test("sin análogo no hay contexto", () => {
  assert.equal(stressToRiskContext({ ...stress, analog: null, noPrecedent: true, impacts: [] }), null);
});

test("clases de activo → tipo de instrumento del Recomendador", () => {
  assert.equal(assetClassToKind("Bonos en dólares"), "bono_usd");
  assert.equal(assetClassToKind("Bonos en pesos CER"), "bono_ars");
  assert.equal(assetClassToKind("Dólar MEP"), "mep");
  assert.equal(assetClassToKind("Caución"), "caucion");
  assert.equal(assetClassToKind("LECAP"), "lecap");
  assert.equal(assetClassToKind("CEDEARs"), "cedear");
  assert.equal(assetClassToKind("Acciones"), "accion");
  assert.equal(assetClassToKind("Agro", "CRES"), "accion");
  assert.equal(assetClassToKind("Otros"), undefined);
});

test("el link al Recomendador lleva la traza y un contexto que se vuelve a leer igual", () => {
  const url = new URL(recommendHrefForStress(stress), "http://x");
  assert.equal(url.pathname, "/recomendador");
  assert.equal(url.searchParams.get("desde"), "trace-abc");
  assert.deepEqual(parseRiskContextParam(url.searchParams.get(RISK_CONTEXT_PARAM)), stressToRiskContext(stress));
});

test("un contexto mal formado en la URL se ignora", () => {
  assert.equal(parseRiskContextParam(null), undefined);
  assert.equal(parseRiskContextParam("no es json"), undefined);
  assert.equal(parseRiskContextParam(JSON.stringify({ analogName: "PASO 2019" })), undefined);
  assert.deepEqual(
    parseRiskContextParam(JSON.stringify({ analogId: "x", analogName: "X", noPrecedent: false, shocks: { mep: "mucho", accion: -0.3 } })),
    { analogId: "x", analogName: "X", noPrecedent: false, shocks: { accion: -0.3 } },
  );
});

test("los activos sin datos no cuentan como un shock de 0 %", () => {
  const withNoData = {
    ...stress,
    impacts: [
      ...stress.impacts,
      { label: "Pampa Energía", symbol: "PAMP", assetClass: "Energía", shockPct: 0, impact: { currency: "ARS", amount: 0 }, noData: true },
      { label: "LECAP S29E7", symbol: "S29E7", assetClass: "LECAP", shockPct: 0, impact: { currency: "ARS", amount: 0 }, noData: true },
    ],
  };
  assert.deepEqual(stressToRiskContext(withNoData), stressToRiskContext(stress));
});

test("si ningún activo tiene datos, el contexto va sin shocks y sin reordenar", () => {
  const allNoData = {
    ...stress,
    impacts: stress.impacts.map((i) => ({ ...i, shockPct: 0, impact: { currency: "ARS", amount: 0 }, noData: true })),
  };
  assert.deepEqual(stressToRiskContext(allNoData), {
    analogId: "paso-2019",
    analogName: "PASO 2019",
    noPrecedent: true,
    shocks: {},
  });
});
