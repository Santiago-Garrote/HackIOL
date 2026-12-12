import type { McpClient } from "../mcp/types.js";
import { addStep } from "../traces/store.js";
import { now } from "../util.js";
import { UNKNOWN_FEE_RATE, feePercent, type FeeRate } from "./options/fee-rate.js";
import { FEE_UNKNOWN_TEXT } from "./options/fees.js";

/** El Recomendador solo lee y valida: nunca `place_*`, `accept_ddjj` ni `update_access_mode`. */
const ALLOWED = /^(get_|simulate_|validate_)/;

/** Respuestas más largas que esto (la curva entera, por ejemplo) se resumen en la traza. */
const MAX_RESULT_CHARS = 4000;

/**
 * Envuelve el `McpClient` de una recomendación: cada tool de IOL que se llama queda en la traza
 * con sus argumentos, la respuesta y la hora. `get_*` y `simulate_*` son pasos `data`;
 * `validate_*` son pasos `validation` con las comisiones que informó IOL (o la tasa medida en la cuenta, o "sin informar").
 * Rechaza cualquier tool que no sea de lectura o validación.
 */
export function tracedMcp(mcp: McpClient, traceId: string, fee: FeeRate = UNKNOWN_FEE_RATE): McpClient {
  return {
    async callTool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      if (!ALLOWED.test(name)) throw new Error(`El Recomendador no puede llamar a ${name}`);
      const calledAt = now();
      const started = Date.now();
      const isValidation = name.startsWith("validate_");
      try {
        const result = await mcp.callTool<T>(name, args);
        const base = { tool: name, args, calledAt, ms: Date.now() - started, result: compact(result) };
        if (isValidation) {
          const { summary, fees } = describeValidation(name, args, result, fee);
          addStep(traceId, "validation", summary, { ...base, fees });
        } else {
          addStep(traceId, "data", `IOL ${name}${describeArgs(args)}`, base);
        }
        return result;
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        addStep(traceId, isValidation ? "validation" : "data", `IOL ${name}${describeArgs(args)} falló: ${error}`, {
          tool: name,
          args,
          calledAt,
          ms: Date.now() - started,
          error,
        });
        throw err;
      }
    },
  };
}

function describeArgs(args: Record<string, unknown>): string {
  const label = args.asset ?? args.symbol ?? args.ticker ?? args.curve_id ?? (args.days != null ? `${args.days} días` : undefined);
  return label === undefined ? "" : ` (${String(label)})`;
}

function compact(result: unknown): unknown {
  const json = JSON.stringify(result);
  if (json === undefined || json.length <= MAX_RESULT_CHARS) return result;
  return { truncated: true, chars: json.length, preview: `${json.slice(0, MAX_RESULT_CHARS)}…` };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Comisiones que trae la respuesta de un `validate_*`, si trae alguna. */
function reportedFees(v: Record<string, unknown>): unknown {
  for (const key of ["fees", "estimated_fees", "commission", "commissions", "cost", "estimated_cost"]) {
    if (v[key] != null) return v[key];
  }
  return undefined;
}

function describeValidation(name: string, args: Record<string, unknown>, raw: unknown, fee: FeeRate) {
  const v = isRecord(raw) && isRecord(raw.result) ? raw.result : raw;
  const what = describeArgs(args);
  if (!isRecord(v)) return { summary: `IOL ${name}${what}: respuesta sin formato conocido`, fees: null };

  const status =
    typeof v.status === "string" ? v.status : v.valid === true ? "válida" : v.valid === false ? "rechazada" : "sin estado";
  const detail =
    status === "requires_ddjj"
      ? ": IOL pide firmar la DDJJ antes de dar costos"
      : typeof v.error === "string"
        ? `: ${v.error}`
        : typeof v.message === "string"
          ? `: ${v.message}`
          : "";
  const reported = reportedFees(v);
  const fees =
    reported !== undefined
      ? { source: "IOL", value: reported }
      : name === "validate_order" && fee.source === "iol"
        ? {
            source: "medida",
            rate: fee.rate,
            sample: fee.sample,
            note: `IOL no informó comisiones: se usa ${feePercent(fee)} por punta, lo cobrado en ${fee.sample} órdenes reales de la cuenta`,
          }
        : {
            source: "sin informar",
            note: `IOL no informó comisiones${name === "validate_order" ? " y no hay órdenes ejecutadas para medirlas" : ""}: ${FEE_UNKNOWN_TEXT}; no se restan`,
          };
  const feesText = reported !== undefined ? "con comisiones de IOL" : "sin comisiones informadas";
  return { summary: `IOL ${name}${what}: ${status}${detail} (${feesText})`, fees };
}
