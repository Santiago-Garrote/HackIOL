import type { Money, Option, PositionImpact } from "../contracts.js";
import type { McpClient } from "../mcp/types.js";
import type { Crisis } from "./crises.js";
import { ASSET_CLASS_LABEL, assetClassOf, type AssetClass } from "./proxies.js";
import { computeDollarShock, computeShock, type DollarShock, type ToolCall } from "./shocks.js";

/** Algo a estresar: una posición de la cartera o una opción del Recomendador, valuada en pesos hoy. */
export interface StressTarget {
  label: string;
  symbol?: string;
  assetClass: AssetClass;
  /** Valor hoy, en pesos. */
  value: number;
  /** true si la posición gana con la suba del dólar (dólar MEP). */
  dollar?: boolean;
}

export interface ApplyResult {
  impacts: PositionImpact[];
  total: { pct: number; amount: Money };
  portfolioValue: Money;
  /** Lo que no se pudo medir o se midió con supuestos; va a la traza. */
  notes: string[];
  /** Proxies usados: `{ symbol, proxy }`; va al paso `alternatives` de la traza. */
  proxies: Array<{ symbol: string; proxy: string }>;
  dollar: DollarShock | null;
}

interface IolPosition {
  quantity: number;
  lot_price?: number;
  unit_price: number;
  asset: { symbol: string; description: string; type: string; units_per_lot: number; currency?: string };
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
const pctText = (n: number) => `${n > 0 ? "+" : ""}${(100 * n).toFixed(1)}%`;

/** La cartera real (`get_portfolio`) como objetivos del stress test (#74). */
export async function portfolioTargets(mcp: McpClient, log?: ToolCall[]): Promise<StressTarget[]> {
  const raw = await mcp.callTool<{ positions?: IolPosition[] }>("get_portfolio");
  log?.push({ tool: "get_portfolio", args: {} });
  return (raw?.positions ?? []).map((p) => {
    const lot = p.asset.units_per_lot || 1;
    const value = p.lot_price != null ? (p.quantity * p.lot_price) / lot : p.quantity * p.unit_price;
    return {
      label: p.asset.symbol,
      symbol: p.asset.symbol,
      assetClass: assetClassOf(p.asset.symbol, p.asset.type),
      value,
    };
  });
}

/** Las opciones del Recomendador como objetivos (#53). Solo las que están en pesos. */
export function optionTargets(options: Option[]): StressTarget[] {
  return options.map((o) => {
    const symbol = o.order.type === "order" ? o.order.symbol : undefined;
    const value = o.amount.amount;
    switch (o.kind) {
      case "mep":
        return { label: o.title, symbol, assetClass: "bono_usd", value, dollar: true };
      case "bono_usd":
        return { label: o.title, symbol, assetClass: "bono_usd", value };
      case "accion":
        return { label: o.title, symbol, assetClass: assetClassOf(symbol ?? "", "ACCIONES"), value };
      case "cedear":
        return { label: o.title, symbol, assetClass: "cedear", value };
      default:
        // caución, LECAP, bono en pesos, FCI, opción: tasa en pesos.
        return { label: o.title, symbol, assetClass: "pesos", value };
    }
  });
}

/**
 * Aplica los shocks de la crisis a cada objetivo (#53, #74). Los porcentajes salen de
 * `get_price_history`; un activo sin historia usa el proxy de su clase (#75). Pesos a tasa fija:
 * 0% nominal (no hay historia de tasas en IOL), con la suba del dólar anotada en `notes`.
 */
export async function applyShocks(
  mcp: McpClient,
  crisis: Crisis,
  targets: StressTarget[],
  log?: ToolCall[],
): Promise<ApplyResult> {
  const notes: string[] = [];
  const proxies: ApplyResult["proxies"] = [];
  const impacts: PositionImpact[] = [];
  let dollar: DollarShock | null | undefined;
  const getDollar = async () => (dollar === undefined ? (dollar = await computeDollarShock(mcp, crisis, log)) : dollar);

  for (const t of targets) {
    const assetClass = ASSET_CLASS_LABEL[t.assetClass];
    if (t.dollar) {
      const d = await getDollar();
      if (!d) {
        notes.push(`${t.label}: sin precios de ${crisis.name} para el dólar implícito; no se estresa`);
        continue;
      }
      const viaProxy = d.pair[0] !== "AL30";
      if (viaProxy) proxies.push({ symbol: "AL30/AL30D", proxy: d.pair.join("/") });
      impacts.push({
        label: viaProxy ? `${t.label} (proxy: dólar ${d.pair.join("/")})` : t.label,
        ...(t.symbol ? { symbol: t.symbol } : {}),
        assetClass: "Dólar MEP",
        shockPct: round(d.pct, 4),
        impact: { currency: "ARS", amount: round(t.value * d.pct, 2) },
        ...(viaProxy ? { proxy: true } : {}),
      });
      continue;
    }

    if (t.assetClass === "pesos") {
      // Las LECAP de hoy no existían en ninguna crisis del catálogo e IOL no guarda historia de
      // tasas de caución: en pesos nominales el capital no cae. La pérdida real (en dólares) va a la traza.
      const d = await getDollar();
      notes.push(
        `${t.label}: en pesos nominales no cae (sin historia de tasas en IOL)` +
          (d ? `; medido en dólares perdería ${(100 * (1 / (1 + d.pct) - 1)).toFixed(1)}% (dólar implícito ${pctText(d.pct)})` : ""),
      );
      impacts.push({
        label: `${t.label} (en pesos, sin shock nominal)`,
        ...(t.symbol ? { symbol: t.symbol } : {}),
        assetClass,
        shockPct: 0,
        impact: { currency: "ARS", amount: 0 },
      });
      continue;
    }

    const shock = t.symbol ? await computeShock(mcp, t.symbol, crisis, t.assetClass, log) : null;
    if (!shock) {
      notes.push(`${t.label}: ni el activo ni sus proxies tienen precios en ${crisis.name}; no se estresa`);
      continue;
    }
    if (shock.proxy) proxies.push({ symbol: shock.proxy, proxy: shock.symbolUsed });
    impacts.push({
      label: shock.proxy ? `${t.label} (proxy: ${shock.symbolUsed})` : t.label,
      ...(t.symbol ? { symbol: t.symbol } : {}),
      assetClass,
      shockPct: round(shock.pct, 4),
      impact: { currency: "ARS", amount: round(t.value * shock.pct, 2) },
      ...(shock.proxy ? { proxy: true } : {}),
    });
  }

  const value = targets.reduce((acc, t) => acc + t.value, 0);
  const amount = impacts.reduce((acc, i) => acc + i.impact.amount, 0);
  return {
    impacts,
    total: { pct: value ? round(amount / value, 4) : 0, amount: { currency: "ARS", amount: round(amount, 2) } },
    portfolioValue: { currency: "ARS", amount: round(value, 2) },
    notes,
    proxies,
    dollar: dollar ?? null,
  };
}
