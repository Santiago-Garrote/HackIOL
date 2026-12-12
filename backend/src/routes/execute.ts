import { Hono } from "hono";
import type { Option } from "../contracts.js";
import { Executor } from "../execute/index.js";
import { HttpError } from "../http-error.js";
import { readJson, requireProfile, requireString, type RouteDeps } from "./deps.js";

/**
 * Ejecución contra el MCP de IOL (`deps.mcp`, siempre el MCP real; los tests pasan uno falso):
 * validar (`validate_*`) → DDJJ (`get_ddjj`, y `accept_ddjj` solo con el sí del usuario) →
 * confirmar (`place_*` con la validación vigente) → estado (`get_order_status`).
 * Errores del MCP → 502; IOL rechaza la validación → 422. Ver `execute/index.ts`.
 */
export function executeRoutes(deps: RouteDeps) {
  const executor = new Executor(deps.mcp);
  return new Hono()
    .post("/execute/validate", async (c) => {
      const body = await readJson(c);
      const option = body.option as Option | undefined;
      if (!option || typeof option !== "object" || !option.id || !option.amount || !option.fees || !option.order) {
        throw new HttpError(400, 'Falta "option" (una Option de /recommend)');
      }
      return c.json(
        await executor.validate({
          option,
          profile: requireProfile(body),
          ...(typeof body.ddjjAcceptToken === "string" ? { ddjjAcceptToken: body.ddjjAcceptToken } : {}),
        }),
      );
    })
    .post("/execute/ddjj", async (c) => {
      const body = await readJson(c);
      if (body.accepted !== true) {
        throw new HttpError(400, 'La declaración jurada solo se acepta con el sí explícito del usuario ("accepted": true)');
      }
      return c.json(
        await executor.acceptDdjj({ requestToken: requireString(body, "requestToken"), traceId: requireString(body, "traceId"), accepted: true }),
      );
    })
    .post("/execute/confirm", async (c) => {
      const body = await readJson(c);
      return c.json(await executor.confirm({ validationId: requireString(body, "validationId"), traceId: requireString(body, "traceId") }));
    })
    .get("/execute/status/:id", async (c) => c.json(await executor.status(c.req.param("id"))));
}
