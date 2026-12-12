import { Hono } from "hono";
import type { Option, StressRequest, StressResponse } from "../contracts.js";
import { HttpError } from "../http-error.js";
import { getRememberedOption } from "../recommender/store.js";
import { applyShocks, optionTargets, portfolioTargets } from "../stress/apply.js";
import { classifyHeadline } from "../stress/classify.js";
import { loadDiscoveredCrises } from "../stress/crises.js";
import { discoverCrisis } from "../stress/discover.js";
import type { WebCitation } from "../ai/web-search.js";
import type { ToolCall } from "../stress/shocks.js";
import { addStep, startTrace } from "../traces/store.js";
import { readJson, requireProfile, requireString, type RouteDeps } from "./deps.js";

const pct = (n: number) => `${n > 0 ? "+" : ""}${(n * 100).toFixed(1)}%`;
const ars = (n: number) => `AR$ ${Math.round(n).toLocaleString("es-AR")}`;

/**
 * `POST /stress` (`StressRequest`) → `StressResponse` (#54).
 * Titular → `classifyHeadline` (la IA solo elige la crisis) → shocks de `get_price_history` en la
 * ventana de esa crisis → aplicados a las opciones (`optionIds`) o a la cartera real.
 * Traza (#55): trigger, reasoning (análogo y método), data (tools y ventana), alternatives
 * (proxies y lo que no se pudo medir) y decision (impacto total).
 */
export function stressRoutes(deps: RouteDeps) {
  return new Hono().post("/stress", async (c) => {
    const body = await readJson(c);
    const req: StressRequest = {
      headline: requireString(body, "headline"),
      profile: requireProfile(body),
      ...(Array.isArray(body.optionIds) ? { optionIds: body.optionIds.map(String) } : {}),
    };

    const options: Option[] = [];
    for (const id of req.optionIds ?? []) {
      const o = await getRememberedOption(id);
      if (!o) throw new HttpError(404, `No encontramos la opción "${id}": pedí una recomendación primero`);
      options.push(o);
    }

    const trace = startTrace("stress", [...new Set(options.map((o) => o.traceId))]);
    addStep(trace.id, "trigger", `Titular: "${req.headline}" · perfil ${req.profile}`, {
      headline: req.headline,
      profile: req.profile,
      ...(req.optionIds ? { optionIds: req.optionIds } : {}),
    });

    await loadDiscoveredCrises();
    const cls = await classifyHeadline(req.headline, { apiKey: process.env.ANTHROPIC_API_KEY });
    let crisis = cls.crisis;
    let reason = cls.reason;
    let method: string = cls.method;
    let sources: WebCitation[] = [];
    // Si el catálogo fijo no tiene nada parecido, buscamos el antecedente en internet.
    if (!crisis) {
      const found = await (deps.discover ?? discoverCrisis)(req.headline, { apiKey: process.env.ANTHROPIC_API_KEY });
      if (found) {
        crisis = found.crisis;
        sources = found.sources;
        method = "internet";
        reason = `${found.reason} (antecedente buscado en internet)`;
      }
    }
    if (!crisis) {
      addStep(trace.id, "reasoning", "Sin precedente: ninguna crisis del catálogo ni de una búsqueda en internet se parece a este titular", {
        method: cls.method,
        reason: cls.reason,
      });
      addStep(trace.id, "decision", "No estresamos: sin un análogo histórico no hay precios de IOL que repetir", {});
      const res: StressResponse = {
        headline: req.headline,
        analog: null,
        noPrecedent: true,
        impacts: [],
        total: { pct: 0, amount: { currency: "ARS", amount: 0 } },
        traceId: trace.id,
      };
      return c.json(res);
    }

    addStep(trace.id, "reasoning", `Crisis más parecida: ${crisis.name} (${crisis.date})`, {
      crisisId: crisis.id,
      method,
      reason,
      summary: crisis.summary,
      window: crisis.window,
      ...(sources.length ? { sources } : {}),
    });

    const calls: ToolCall[] = [];
    const result = await withMcpErrors(async () => {
      const targets = options.length ? optionTargets(options) : await portfolioTargets(deps.mcp, calls);
      return applyShocks(deps.mcp, crisis, targets, calls);
    });

    addStep(trace.id, "data", `Precios de IOL entre ${crisis.window.from} y ${crisis.window.to} (${calls.length} consultas)`, {
      tools: [...new Set(calls.map((x) => x.tool))],
      window: crisis.window,
      calls,
      ...(result.dollar ? { dollar: result.dollar } : {}),
      // De dónde salió la clase de cada activo: IOL (get_asset_info), internet (con URLs) o lista fija.
      assetClasses: result.classes,
    });
    if (result.proxies.length || result.notes.length) {
      addStep(
        trace.id,
        "alternatives",
        result.proxies.length
          ? `Proxies: ${result.proxies.map((p) => `${p.symbol} → ${p.proxy}`).join(", ")}`
          : "Activos medidos con supuestos",
        { proxies: result.proxies, notes: result.notes },
      );
    }
    addStep(trace.id, "decision", `Si se repite ${crisis.name}: ${pct(result.total.pct)} (${ars(result.total.amount.amount)})`, {
      total: result.total,
      portfolioValue: result.portfolioValue,
      target: options.length ? "opciones del Recomendador" : "cartera real",
    });

    const res: StressResponse = {
      headline: req.headline,
      analog: { id: crisis.id, name: crisis.name, date: crisis.date, reason },
      noPrecedent: false,
      impacts: result.impacts,
      total: result.total,
      portfolioValue: result.portfolioValue,
      traceId: trace.id,
    };
    return c.json(res);
  });
}

async function withMcpErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, err instanceof Error ? err.message : String(err));
  }
}
