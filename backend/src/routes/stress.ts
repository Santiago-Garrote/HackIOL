import { Hono } from "hono";
import type { Option, StressRequest, StressResponse, StressScenario } from "../contracts.js";
import type { WebSearchOptions } from "../ai/web-search.js";
import { HttpError } from "../http-error.js";
import { getRememberedOption } from "../recommender/store.js";
import { applyShocks, classifyTargets, optionTargets, portfolioTargets, type ApplyResult } from "../stress/apply.js";
import { loadDiscoveredCrises } from "../stress/crises.js";
import { discoverSituations, type ScopeRow, type Situation, type SituationsResult } from "../stress/discover.js";
import { allNoData, buildOutlook } from "../stress/outlook.js";
import { mentionedScope, resolveScope, type ResolvedScope } from "../stress/scope.js";
import type { ToolCall } from "../stress/shocks.js";
import { addStep, startTrace } from "../traces/store.js";
import { readJson, requireProfile, requireString, type RouteDeps } from "./deps.js";

const pct = (n: number) => `${n > 0 ? "+" : ""}${(n * 100).toFixed(1)}%`;
const ars = (n: number) => `AR$ ${Math.round(n).toLocaleString("es-AR")}`;

/**
 * `POST /stress` (`StressRequest`) → `StressResponse` (#54).
 * Filas (opciones `optionIds` o cartera real, ya clasificadas) → `discoverSituations` (la IA con
 * búsqueda en internet propone hasta 3 situaciones parecidas, buenas o malas, y el alcance) →
 * shocks de `get_price_history` en la ventana de cada una, sobre las mismas filas → rangos y un
 * resumen ("qué veríamos hoy"). `analog`/`impacts`/`total` repiten la primera situación.
 * Traza (#55): trigger, reasoning (situaciones, tono y alcance), data (una por ventana),
 * alternatives (proxies, situaciones descartadas, filas fuera del alcance) y decision (rango total).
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
    const web = { apiKey: process.env.ANTHROPIC_API_KEY, ...(process.env.WEB_SEARCH_MODEL ? { model: process.env.WEB_SEARCH_MODEL } : {}) };

    // Las filas (y su clase) van antes de la IA: el modelo las ve para decidir el alcance.
    const shared: ToolCall[] = [];
    const classified = await withMcpErrors(async () => {
      const targets = options.length ? optionTargets(options) : await portfolioTargets(deps.mcp, shared);
      return classifyTargets(deps.mcp, targets, { web }, shared);
    });
    const rows = classified.targets.map((t) => ({
      label: t.label,
      ...(t.symbol ? { symbol: t.symbol } : {}),
      ...(t.assetClass ? { assetClass: t.assetClass } : {}),
      ...(t.sector ? { sector: t.sector } : {}),
    }));

    const found = await findSituations(deps, req.headline, web, rows);
    if (!found.crisis) {
      addStep(trace.id, "reasoning", `Sin precedente: ${found.reason}`, { cause: found.cause, reason: found.reason });
      addStep(trace.id, "decision", "No estresamos: sin un análogo histórico no hay precios de IOL que repetir", {});
      const res: StressResponse = {
        headline: req.headline,
        analog: null,
        noPrecedent: true,
        noPrecedentReason: found.reason,
        impacts: [],
        total: { pct: 0, amount: { currency: "ARS", amount: 0 } },
        traceId: trace.id,
      };
      return c.json(res);
    }
    const { situations, sources } = found;
    const reasonOf = (s: Situation) =>
      s.reused ? `${s.reason} (antecedente ya encontrado en una búsqueda anterior)` : `${s.reason} (antecedente buscado en internet)`;

    // El usuario dijo qué tiene ("tengo todo en Nvidia y TSMC"): se estresa esa cartera hipotética
    // en vez de la real. Con opciones del Recomendador se estresan las opciones elegidas.
    const mentioned = !options.length && found.mentioned?.length ? found.mentioned : undefined;
    let resolved: ResolvedScope;
    let preclassified = { classes: classified.classes, unclassified: classified.unclassified };
    if (mentioned) {
      const realValue = classified.targets.reduce((acc, t) => acc + t.value, 0);
      const m = mentionedScope(mentioned, realValue);
      const reclassified = await withMcpErrors(() => classifyTargets(deps.mcp, m.targets, { web }, shared));
      resolved = { ...m, targets: reclassified.targets, excluded: classified.targets.map((t) => t.label) };
      preclassified = {
        classes: mentioned
          .filter((x) => x.symbol !== "USD" && x.symbol !== "PESOS")
          .map((x) => ({ symbol: x.symbol, assetClass: x.assetClass, source: "internet" as const, detail: "Lo nombró el usuario; clase según la IA" })),
        unclassified: [],
      };
      addStep(trace.id, "reasoning", `Cartera mencionada: ${mentioned.map((x) => x.symbol).join(", ")} · ${m.scope.reason}`, {
        mentioned,
        hypotheticalValue: m.total,
        realPortfolioValue: realValue,
        split: "partes iguales",
        replacedRows: classified.targets.map((t) => t.label),
      });
    } else {
      resolved = resolveScope(
        found.scope,
        classified.targets,
        found.scope ? "El titular es general: se estresa todo" : "Sin alcance propuesto por la IA: se estresa todo",
      );
    }
    const { scope } = resolved;
    const first = situations[0];
    addStep(
      trace.id,
      "reasoning",
      `Situaciones parecidas: ${situations.map((s) => `${s.crisis.name} (${s.crisis.date}, ${s.tone})`).join("; ")} · alcance: ${scope.reason}`,
      {
        // Compatibilidad: la primera (la más parecida) arriba.
        crisisId: first.crisis.id,
        method: first.reused ? "memoria" : "internet",
        reason: reasonOf(first),
        summary: first.crisis.summary,
        window: first.crisis.window,
        situations: situations.map((s) => ({
          crisisId: s.crisis.id,
          name: s.crisis.name,
          date: s.crisis.date,
          tone: s.tone,
          window: s.crisis.window,
          method: s.reused ? "memoria" : "internet",
          reason: s.reason,
        })),
        scope,
        ...(sources.length ? { sources } : {}),
      },
    );

    const measured = await Promise.all(
      situations.map(async (s) => {
        const log: ToolCall[] = [];
        try {
          const result = await applyShocks(deps.mcp, s.crisis, resolved.targets, log, { web, preclassified });
          return { s, log, result };
        } catch (err) {
          return { s, log, error: err instanceof Error ? err.message : String(err) };
        }
      }),
    );
    const ok = measured.filter((m): m is typeof m & { result: ApplyResult } => "result" in m && !!m.result);
    const failed = measured.filter((m) => "error" in m) as Array<{ s: Situation; error: string }>;
    if (!ok.length) throw new HttpError(502, failed[0]?.error ?? "No se pudo medir ninguna situación con IOL");

    ok.forEach((m, i) => {
      const calls = i === 0 ? [...shared, ...m.log] : m.log;
      addStep(
        trace.id,
        "data",
        `${m.s.crisis.name}: precios de IOL entre ${m.s.crisis.window.from} y ${m.s.crisis.window.to} (${calls.length} consultas)`,
        {
          crisisId: m.s.crisis.id,
          tools: [...new Set(calls.map((x) => x.tool))],
          window: m.s.crisis.window,
          calls,
          ...(m.result.dollar ? { dollar: m.result.dollar } : {}),
          // De dónde salió la clase de cada activo: IOL (get_asset_info) o internet (con URLs).
          assetClasses: m.result.classes,
          ...(m.result.unclassified.length ? { unclassified: m.result.unclassified } : {}),
        },
      );
    });

    const proxies = ok.flatMap((m) => m.result.proxies.map((p) => ({ ...p, crisisId: m.s.crisis.id })));
    const notes = ok.flatMap((m) => m.result.notes.map((n) => `${m.s.crisis.name}: ${n}`));
    const dropped = failed.map((f) => ({ crisisId: f.s.crisis.id, name: f.s.crisis.name, error: f.error }));
    if (proxies.length || notes.length || dropped.length || resolved.excluded.length) {
      const parts = [
        ...(proxies.length ? [`Proxies: ${[...new Set(proxies.map((p) => `${p.symbol} → ${p.proxy}`))].join(", ")}`] : []),
        ...(dropped.length ? [`Situaciones descartadas (no se pudieron medir): ${dropped.map((d) => d.name).join(", ")}`] : []),
        ...(resolved.excluded.length
          ? [`${mentioned ? "Cartera real reemplazada por la mencionada" : "Filas fuera del alcance"}: ${resolved.excluded.join(", ")}`]
          : []),
      ];
      addStep(trace.id, "alternatives", parts.length ? parts.join(" · ") : "Activos medidos con supuestos", {
        proxies,
        notes,
        ...(dropped.length ? { droppedSituations: dropped } : {}),
        ...(resolved.excluded.length ? { excludedRows: resolved.excluded } : {}),
        ...(resolved.ignored.assetClasses.length || resolved.ignored.symbols.length ? { ignoredScope: resolved.ignored } : {}),
      });
    }

    const scenarios: StressScenario[] = ok.map((m) => ({
      analog: {
        id: m.s.crisis.id,
        name: m.s.crisis.name,
        date: m.s.crisis.date,
        reason: reasonOf(m.s),
        summary: m.s.crisis.summary,
        window: m.s.crisis.window,
        tone: m.s.tone,
      },
      impacts: m.result.impacts,
      total: m.result.total,
    }));
    const outlook = await buildOutlook(req.headline, scenarios, web);
    const main = ok[0];
    const t = outlook.total;
    addStep(
      trace.id,
      "decision",
      allNoData(scenarios)
        ? `Sin precios de IOL para estos activos en ninguna de las ${scenarios.length} situación(es): no se mide el impacto`
        : `Si se repite ${main.s.crisis.name}: ${pct(main.result.total.pct)} (${ars(main.result.total.amount.amount)}) · rango ${pct(t.min)} a ${pct(t.max)} en ${scenarios.length} situación(es)`,
      {
        total: main.result.total,
        totalRange: outlook.total,
        outlook: { summary: outlook.summary, source: outlook.source },
        portfolioValue: main.result.portfolioValue,
        target: options.length ? "opciones del Recomendador" : mentioned ? "cartera mencionada (hipotética)" : "cartera real",
        scope,
      },
    );

    const res: StressResponse = {
      headline: req.headline,
      analog: { id: main.s.crisis.id, name: main.s.crisis.name, date: main.s.crisis.date, reason: reasonOf(main.s) },
      noPrecedent: false,
      impacts: main.result.impacts,
      total: main.result.total,
      portfolioValue: main.result.portfolioValue,
      scenarios,
      outlook,
      scope,
      traceId: trace.id,
    };
    return c.json(res);
  });
}

/**
 * Las situaciones: `deps.discoverSituations` (o la real), salvo que los tests inyecten el viejo
 * `deps.discover` (una sola crisis), que se adapta a una situación sin alcance.
 */
async function findSituations(
  deps: RouteDeps,
  headline: string,
  web: WebSearchOptions,
  rows: ScopeRow[],
): Promise<SituationsResult> {
  if (deps.discoverSituations || !deps.discover) return (deps.discoverSituations ?? discoverSituations)(headline, { ...web, rows });
  const one = await deps.discover(headline, web);
  if (!one.crisis) return one;
  return {
    crisis: one.crisis,
    situations: [{ crisis: one.crisis, reason: one.reason, tone: one.crisis.tone ?? "mixta", ...(one.reused ? { reused: true } : {}) }],
    sources: one.sources,
  };
}

async function withMcpErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, err instanceof Error ? err.message : String(err));
  }
}
