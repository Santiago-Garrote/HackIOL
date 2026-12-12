// Clasificación de errores del backend (#66):
//   node --test src/lib/api/errors.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, describeError, isUnavailable } from "./errors.ts";

test("404 de ruta inexistente o 501: endpoint no disponible", () => {
  assert.equal(isUnavailable(404, "No existe POST /stress"), true);
  assert.equal(isUnavailable(404, undefined), true);
  assert.equal(isUnavailable(501, "Not implemented"), true);
});

test("404 de un recurso y otros status: no es 'no disponible'", () => {
  assert.equal(isUnavailable(404, "Traza abc no encontrada"), false);
  assert.equal(isUnavailable(422, "¿Para cuántos días?"), false);
  assert.equal(isUnavailable(502, undefined), false);
});

test("describeError", () => {
  assert.equal(describeError(new ApiError(404, "POST /stress", "No existe POST /stress", true)).kind, "unavailable");
  assert.deepEqual(describeError(new ApiError(422, "POST /recommend", "¿Para cuántos días?")), {
    kind: "input",
    message: "¿Para cuántos días?",
  });
  assert.equal(describeError(new ApiError(0, "GET /balance", "sin conexión")).kind, "offline");
  assert.equal(describeError(new ApiError(502, "GET /balance", "IOL caído")).kind, "failure");
  assert.deepEqual(describeError(new Error("x")), { kind: "failure", message: "x" });
});
