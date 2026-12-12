/**
 * Lo mínimo que necesita el export. Sirve para las dos formas de traza que conviven:
 * la de `contracts.ts` (store en memoria) y la v3 de `traces/types.ts` (logger).
 */
export interface PlaybookStep {
  step: string;
  summary: string;
  detail?: unknown;
}
export interface PlaybookTrace {
  id: string;
  kind: "recommend" | "stress" | "execute" | "rule" | "module";
  createdAt: string;
  steps: readonly PlaybookStep[];
}
type Trace = PlaybookTrace;
type TraceStep = PlaybookStep;

/**
 * Playbooks de Claude (#89, M4-R1). Convierte una traza en un Markdown que alguien puede
 * pegar en Claude con el conector de IOL para repetir el mismo flujo.
 */

export interface PlaybookToolCall {
  tool: string;
  args?: Record<string, unknown>;
}

const TITLES: Record<Trace["kind"], string> = {
  recommend: "Dónde pongo $X por N días",
  stress: "Qué le pasa a mi cartera si se repite una crisis",
  execute: "Ejecutar una operación en IOL",
  rule: "Aplicar una regla permanente del Auto inversor",
  module: "Decisión de un módulo del Auto inversor",
};

/** Tools de IOL que suelen usarse si la traza no dejó registro explícito. */
const DEFAULT_TOOLS: Record<Trace["kind"], string[]> = {
  recommend: ["get_balance", "get_caucion_rate", "validate_caucion", "get_yield_curve", "simulate_fixed_income_by_amount"],
  stress: ["get_portfolio", "get_price_history"],
  execute: ["validate_order", "validate_caucion", "get_ddjj", "place_order", "place_caucion"],
  rule: ["get_balance", "get_caucion_rate", "validate_caucion"],
  module: ["get_portfolio", "get_next_corporate_events", "get_options_chain"],
};

const TOOL_NAME = /\b((?:get|validate|simulate|place|subscribe|redeem|accept|cancel|show|create|delete|update)_[a-z_]+)\b/g;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Saca las llamadas a tools de un paso: `{tool, input|args}`, `{tools: [...]}` o nombres en el resumen. */
function callsFromStep(step: TraceStep): PlaybookToolCall[] {
  const d = step.detail;
  const out: PlaybookToolCall[] = [];
  const pushRecord = (r: Record<string, unknown>) => {
    if (typeof r.tool !== "string") return false;
    const args = r.args ?? r.arguments ?? r.input;
    out.push({ tool: r.tool, ...(isRecord(args) ? { args } : {}) });
    return true;
  };
  if (Array.isArray(d)) d.forEach((x) => isRecord(x) && pushRecord(x));
  else if (isRecord(d)) {
    if (!pushRecord(d)) {
      if (Array.isArray(d.tools)) for (const t of d.tools) typeof t === "string" ? out.push({ tool: t }) : isRecord(t) && pushRecord(t);
      if (Array.isArray(d.calls)) d.calls.forEach((x) => isRecord(x) && pushRecord(x));
    }
  }
  if (out.length === 0) for (const m of step.summary.matchAll(TOOL_NAME)) out.push({ tool: m[1] });
  return out;
}

/** Tools de IOL en el orden en que aparecen en la traza (sin repetir la misma tool+args). */
export function toolCalls(trace: Trace): PlaybookToolCall[] {
  const seen = new Set<string>();
  const calls: PlaybookToolCall[] = [];
  for (const step of trace.steps) {
    if (step.step !== "data" && step.step !== "validation" && step.step !== "outcome") continue;
    for (const call of callsFromStep(step)) {
      const key = `${call.tool}:${JSON.stringify(call.args ?? {})}`;
      if (seen.has(key)) continue;
      seen.add(key);
      calls.push(call);
    }
  }
  return calls;
}

const quote = (s: string) => s.replace(/\s+/g, " ").trim();

function originalRequest(trace: Trace): string {
  const trigger = trace.steps.find((s) => s.step === "trigger");
  if (!trigger) return "(la traza no registró el pedido)";
  const d = trigger.detail;
  if (isRecord(d) && typeof d.text === "string") return d.text;
  if (isRecord(d) && typeof d.input === "string") return d.input;
  return trigger.summary;
}

/** Arma el playbook en Markdown. */
export function traceToPlaybook(trace: Trace): string {
  const calls = toolCalls(trace);
  const decision = trace.steps.filter((s) => s.step === "decision");
  const alternatives = trace.steps.filter((s) => s.step === "alternatives");
  const lines: string[] = [];

  lines.push(`# Playbook: ${TITLES[trace.kind]}`, "");
  lines.push(
    "> Pegá este playbook en Claude con el conector de IOL activo. Claude repite el flujo con tus datos de hoy.",
    `> Generado desde la traza \`${trace.id}\` (${trace.createdAt}).`,
    "",
  );

  lines.push("## Pedido original", "", `> ${quote(originalRequest(trace))}`, "");
  lines.push("Reemplazá monto, plazo o titular por los tuyos si querés otro caso.", "");

  lines.push("## Pasos con el conector de IOL", "");
  if (calls.length === 0) {
    lines.push("La traza no registró llamadas. Usá estas tools de IOL, en este orden:", "");
    DEFAULT_TOOLS[trace.kind].forEach((t, i) => lines.push(`${i + 1}. \`${t}\``));
  } else {
    calls.forEach((c, i) => {
      const args = c.args && Object.keys(c.args).length ? ` con \`${JSON.stringify(c.args)}\`` : "";
      lines.push(`${i + 1}. \`${c.tool}\`${args}`);
    });
  }
  lines.push("");

  lines.push("## Regla de decisión", "");
  if (decision.length === 0 && alternatives.length === 0) {
    lines.push("- Compará las opciones por resultado neto en pesos (después de comisiones) y elegí la mejor que encaje con el perfil de riesgo.");
  } else {
    for (const a of alternatives) lines.push(`- ${quote(a.summary)}`);
    for (const d of decision) lines.push(`- **Decisión:** ${quote(d.summary)}`);
  }
  lines.push("- Mostrá siempre todas las opciones comparadas y por qué se descartó cada una.", "");

  lines.push("## Recaudos", "");
  lines.push(
    "- Antes de ejecutar cualquier orden, caución o FCI, llamá a la tool `validate_*` correspondiente (`validate_order`, `validate_caucion`, `validate_fci_subscription`, `validate_fci_redemption`) y mostrá el resultado.",
    "- Nunca llames a `accept_ddjj` sin el sí explícito del usuario en el chat.",
    "- No ejecutes nada sin que el usuario confirme la operación.",
    "- No es asesoramiento financiero.",
    "",
  );

  return lines.join("\n");
}
