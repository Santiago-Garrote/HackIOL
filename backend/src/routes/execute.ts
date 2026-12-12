import { Hono } from "hono";
import type { AcceptDdjjRequest, ExecuteConfirmRequest, ExecuteValidateRequest, Option } from "../contracts.js";
import { HttpError } from "../http-error.js";
import { mockAcceptDdjj, mockConfirm, mockOrderStatus, mockValidate } from "../mocks/mock-api.js";
import { readJson, requireProfile, requireString, type RouteDeps } from "./deps.js";

/**
 * Ejecución: validar → (DDJJ) → confirmar → estado. Todo mock por ahora.
 * Cuando sea real: siempre `validate_*` antes de `place_*`, y `accept_ddjj` solo con el sí explícito del usuario.
 */
export function executeRoutes(_deps: RouteDeps) {
  return new Hono()
    .post("/execute/validate", async (c) => {
      const body = await readJson(c);
      const option = body.option as Option | undefined;
      if (!option || typeof option !== "object" || !option.id || !option.amount || !option.fees) {
        throw new HttpError(400, 'Falta "option" (una Option de /recommend)');
      }
      const req: ExecuteValidateRequest = {
        option,
        profile: requireProfile(body),
        ...(typeof body.ddjjAcceptToken === "string" ? { ddjjAcceptToken: body.ddjjAcceptToken } : {}),
      };
      return c.json(mockValidate(req));
    })
    .post("/execute/ddjj", async (c) => {
      const body = await readJson(c);
      const req: AcceptDdjjRequest = { requestToken: requireString(body, "requestToken"), traceId: requireString(body, "traceId") };
      return c.json(mockAcceptDdjj(req));
    })
    .post("/execute/confirm", async (c) => {
      const body = await readJson(c);
      const req: ExecuteConfirmRequest = { validationId: requireString(body, "validationId"), traceId: requireString(body, "traceId") };
      return c.json(mockConfirm(req));
    })
    .get("/execute/status/:id", (c) => c.json(mockOrderStatus(c.req.param("id"))));
}
