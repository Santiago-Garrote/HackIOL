// Chequeo rápido de la política de perfil (#77), sin dependencias:
//   node --test src/lib/policy.test.mjs
// Node 23.6+ importa el .ts directo (type stripping).
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPolicy } from "./policy.ts";

/** Opción mínima: a la política solo le importan `kind` y `order`. */
function option(kind, order = { type: "order", symbol: "GGAL", market: "BCBA", side: "buy", amount: 1, settlementTerm: "t1" }) {
  return { kind, order };
}

test("conservador: caución, LECAP y MEP pasan", () => {
  for (const kind of ["caucion", "lecap", "mep"]) {
    assert.deepEqual(checkPolicy("conservador", option(kind)), { allowed: true }, kind);
  }
});

test("'compralo en GGAL' con perfil conservador queda bloqueado con explicación", () => {
  const decision = checkPolicy("conservador", option("accion"));
  assert.equal(decision.allowed, false);
  assert.match(decision.reason, /^Bloqueado: tu perfil conservador no permite acciones\./);
  assert.match(decision.reason, /cambiá tu perfil a agresivo/);
});

test("moderado suma bonos en pesos, pero no acciones ni CEDEARs", () => {
  assert.equal(checkPolicy("conservador", option("bono_ars")).allowed, false);
  assert.equal(checkPolicy("conservador", option("bono_usd")).allowed, false);
  assert.equal(checkPolicy("moderado", option("bono_usd")).allowed, true);
  assert.equal(checkPolicy("moderado", option("bono_ars")).allowed, true);
  assert.equal(checkPolicy("moderado", option("accion")).allowed, false);
  assert.equal(checkPolicy("moderado", option("cedear")).allowed, false);
  assert.match(checkPolicy("conservador", option("bono_ars")).reason, /a moderado o agresivo\./);
});

test("agresivo opera todo, pero en opciones solo compra puts", () => {
  for (const kind of ["accion", "cedear", "fci", "bono_ars"]) {
    assert.equal(checkPolicy("agresivo", option(kind)).allowed, true, kind);
  }
  const put = { type: "order", symbol: "GFGV6500AB", market: "BCBA", side: "buy", quantity: 1, settlementTerm: "t1" };
  assert.equal(checkPolicy("agresivo", option("opcion", put)).allowed, true);
  assert.equal(checkPolicy("agresivo", option("opcion", { ...put, side: "sell" })).allowed, false);
  assert.equal(checkPolicy("agresivo", option("opcion", { ...put, symbol: "GFGC6500AB" })).allowed, false);
  assert.equal(checkPolicy("moderado", option("opcion", put)).allowed, false);
});

test("vender una acción que ya tenés (stop-loss, #94) pasa con cualquier perfil", () => {
  const sell = { type: "order", symbol: "GGAL", market: "BCBA", side: "sell", quantity: 100, settlementTerm: "t1" };
  for (const profile of ["conservador", "moderado", "agresivo"]) {
    assert.deepEqual(checkPolicy(profile, option("accion", sell)), { allowed: true }, profile);
  }
});
