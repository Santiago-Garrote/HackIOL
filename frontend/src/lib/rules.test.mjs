// Reglas permanentes (#93): el evaluador es puro, se prueba sin dependencias.
//   node --test src/lib/rules.test.mjs
// Node 23.6+ importa el .ts directo (type stripping).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CAUCION_MIN_ARS, evaluateRule, newRule, parseRules } from "./rules.ts";
import { checkPolicy } from "./policy.ts";

const rule = (template, keepArs, enabled = true) => ({ ...newRule(template, keepArs, new Date("2026-12-12T15:00:00Z")), enabled });

test("caución: con $10M y dejando $2M, propone colocar $8M a 1 día", () => {
  const ev = evaluateRule(rule("caucion_ociosa", 2_000_000), { ars: 10_000_000 });
  assert.equal(ev.fired, true);
  assert.equal(ev.proposal.kind, "caucion");
  assert.deepEqual(ev.proposal.order, { type: "caucion", currency: "ARS", amount: 8_000_000, termDays: 1 });
  assert.equal(ev.proposal.amount.amount, 8_000_000);
  assert.match(ev.reason, /Sobran/);
});

test("caución: no se activa si lo que sobra no llega al mínimo de IOL", () => {
  const ev = evaluateRule(rule("caucion_ociosa", 2_000_000), { ars: 2_000_000 + CAUCION_MIN_ARS - 1 });
  assert.equal(ev.fired, false);
  assert.match(ev.reason, /mínimo/);
  assert.equal(evaluateRule(rule("caucion_ociosa", 2_000_000), { ars: 2_000_000 + CAUCION_MIN_ARS }).fired, true);
});

test("no se activa si no hay pesos de sobra", () => {
  const ev = evaluateRule(rule("caucion_ociosa", 5_000_000), { ars: 1_000_000 });
  assert.equal(ev.fired, false);
  assert.match(ev.reason, /No hay pesos de sobra/);
});

test("una regla pausada nunca propone nada", () => {
  const ev = evaluateRule(rule("caucion_ociosa", 0, false), { ars: 10_000_000 });
  assert.equal(ev.fired, false);
  assert.match(ev.reason, /pausada/);
});

test("excedente a MEP: propone una compra de AL30 por el excedente", () => {
  const ev = evaluateRule(rule("excedente_mep", 5_000_000), { ars: 6_000_000 });
  assert.equal(ev.fired, true);
  assert.equal(ev.proposal.kind, "mep");
  assert.equal(ev.proposal.order.type, "order");
  assert.equal(ev.proposal.order.amount, 1_000_000);
});

test("lo que proponen las reglas lo permite el perfil conservador", () => {
  for (const template of ["caucion_ociosa", "excedente_mep"]) {
    const ev = evaluateRule(rule(template, 0), { ars: 10_000_000 });
    assert.deepEqual(checkPolicy("conservador", { ...ev.proposal, traceId: "t" }), { allowed: true }, template);
  }
});

test("parseRules descarta JSON roto y reglas mal formadas", () => {
  assert.deepEqual(parseRules(null), []);
  assert.deepEqual(parseRules("{no es json"), []);
  assert.deepEqual(parseRules('{"a":1}'), []);
  const ok = rule("caucion_ociosa", 1_000_000);
  assert.deepEqual(parseRules(JSON.stringify([ok, { id: "x", template: "otra" }])), [ok]);
});

test("newRule redondea y no acepta montos negativos", () => {
  assert.equal(newRule("caucion_ociosa", -5).keepArs, 0);
  assert.equal(newRule("caucion_ociosa", 1234.6).keepArs, 1235);
});
