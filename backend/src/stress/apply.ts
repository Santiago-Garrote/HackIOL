import type { Money, Option, PositionImpact } from "../contracts.js";
import type { McpClient } from "../mcp/types.js";
import type { Crisis } from "./crises.js";
import type { WebSearchOptions } from "../ai/web-search.js";
import { resolveAssetClass, type AssetClassResolution } from "./classify-asset.js";
import { assetClassLabel, type AssetClass } from "./proxies.js";
import { computeDollarShock, computeShock, type DollarShock, type ToolCall } from "./shocks.js";

/** Algo a estresar: una posición de la cartera o una opción del Recomendador, valuada en pesos hoy. */
export interface StressTarget {
  label: string;
  symbol?: string;
  /** Clase conocida de antemano (p. ej. el `kind` de una opción). Sin clase ni `iolType`: "sin datos". */
  assetClass?: AssetClass;
  /** Sector del emisor, si IOL o internet lo dieron. */
  sector?: string;
  /** Valor hoy, en pesos. */
  value: number;
  /** true si la posición gana con la suba del dólar (dólar MEP). */
  dollar?: boolean;
  /**
   * `type` de IOL. Si está, `applyShocks` resuelve la clase con IOL → internet
   * (`resolveAssetClass`); si no se puede, el activo queda "sin datos".
   */
  iolType?: string;
  /** Id de la opción del Recomendador; pasa a `PositionImpact.optionId`. */
  optionId?: string;
}

/** De dónde salió la clase de cada activo; va a la traza. */
export interface ClassOrigin extends AssetClassResolution {
  symbol: string;
}

export interface ApplyResult {
  impacts: PositionImpact[];
  total: { pct: number; amount: Money };
  portfolioValue: Money;
  /** Lo que no se pudo medir o se midió con supuestos; va a la traza. */
  notes: string[];
  /** Proxies usados: `{ symbol, proxy }`; va al paso `alternatives` de la traza. */
  proxies: Array<{ symbol: string; proxy: string; source?: "cartera" | "internet"; citations?: Array<{ url: string; title?: string }> }>;
  dollar: DollarShock | null;
  /** Clase de cada activo y su origen: IOL (`get_asset_info`) o internet (con URLs). */
  classes: ClassOrigin[];
  /** Activos que no se pudieron clasificar (ni IOL ni internet): van como "sin datos". */
  unclassified: string[];
}

export interface ApplyOptions {
  /** Opciones de la búsqueda web (clase y proxies). Sin `ANTHROPIC_API_KEY` no se busca. */
  web?: WebSearchOptions & { noWeb?: boolean };
  /** Los objetivos ya vienen clasificados (`classifyTargets`): no se vuelve a resolver la clase. */
  preclassified?: { classes: ClassOrigin[]; unclassified: string[] };
}

export interface Classified {
  targets: StressTarget[];
  classes: ClassOrigin[];
  unclassified: string[];
}

/**
 * Resuelve la clase de cada objetivo con IOL → internet (`resolveAssetClass`). Se hace antes de
 * buscar las situaciones para que la IA vea las filas y decida el alcance del estrés.
 */
export async function classifyTargets(
  mcp: McpClient,
  targets: StressTarget[],
  opts: ApplyOptions = {},
  log?: ToolCall[],
): Promise<Classified> {
  const classes: ClassOrigin[] = [];
  const unclassified: string[] = [];
  const out = await Promise.all(
    targets.map(async (t) => {
      if (!t.symbol || t.iolType === undefined || t.dollar) return t;
      const r = await resolveAssetClass(mcp, t.symbol, t.iolType, { ...opts.web, log });
      if (!r) {
        unclassified.push(t.symbol);
        return t;
      }
      classes.push({ symbol: t.symbol, ...r });
      return { ...t, assetClass: r.assetClass, ...(r.sector ? { sector: r.sector } : {}) };
    }),
  );
  return { targets: out, classes, unclassified };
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
      iolType: p.asset.type,
      value,
    };
  });
}

/** Las opciones del Recomendador como objetivos (#53). Solo las que están en pesos. */
export function optionTargets(options: Option[]): StressTarget[] {
  return options.map((o) => ({ ...optionTarget(o), optionId: o.id }));
}

function optionTarget(o: Option): StressTarget {
  {
    const symbol = o.order.type === "order" ? o.order.symbol : undefined;
    const value = o.amount.amount;
    switch (o.kind) {
      case "mep":
        return { label: o.title, symbol, assetClass: "bono_usd", value, dollar: true };
      case "bono_usd":
        return { label: o.title, symbol, assetClass: "bono_usd", value };
      case "accion":
        return {
          label: o.title,
          symbol,
          assetClass: "accion" as const,
          ...(symbol ? { iolType: "ACCIONES" } : {}),
          value,
        };
      case "cedear":
        return { label: o.title, symbol, assetClass: "cedear", value };
      default:
        // caución, LECAP, bono en pesos, FCI, opción: tasa en pesos.
        return { label: o.title, symbol, assetClass: "pesos", value };
    }
  }
}

/**
 * Aplica los shocks de la crisis a cada objetivo (#53, #74). Los porcentajes salen de
 * `get_price_history`; un activo sin historia usa como proxy otro de su clase en la cartera o uno
 * sugerido por internet (#75). Un activo sin clase ni precios queda "sin datos". Pesos a tasa fija:
 * sus propios precios (o los de otro activo en pesos de la cartera) si IOL los tiene en la ventana;
 * si no, la pérdida del peso medida con el dólar implícito de IOL (proxy, anotado en la traza).
 */
export async function applyShocks(
  mcp: McpClient,
  crisis: Crisis,
  targets: StressTarget[],
  log?: ToolCall[],
  opts: ApplyOptions = {},
): Promise<ApplyResult> {
  const notes: string[] = [];
  const proxies: ApplyResult["proxies"] = [];
  let classes: ClassOrigin[];
  let unclassified: string[];
  if (opts.preclassified) {
    ({ classes, unclassified } = opts.preclassified);
  } else {
    ({ targets, classes, unclassified } = await classifyTargets(mcp, targets, opts, log));
  }
  const noData = (t: StressTarget, why: string): PositionImpact => {
    notes.push(`${t.label}: ${why}; queda sin datos`);
    return {
      label: `${t.label} (sin datos)`,
      ...(t.symbol ? { symbol: t.symbol } : {}),
      assetClass: t.assetClass ? assetClassLabel(t.assetClass, t.sector) : "Sin datos",
      shockPct: 0,
      impact: { currency: "ARS", amount: 0 },
      noData: true,
    };
  };
  const impacts: PositionImpact[] = [];
  let dollar: DollarShock | null | undefined;
  const getDollar = async () => (dollar === undefined ? (dollar = await computeDollarShock(mcp, crisis, log)) : dollar);

  for (const t of targets) {
    if (t.dollar) {
      const d = await getDollar();
      if (!d) {
        impacts.push(noData(t, `sin precios de ${crisis.name} para el dólar implícito`));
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

    if (!t.assetClass) {
      impacts.push(noData(t, "ni IOL ni internet dicen qué clase de activo es"));
      continue;
    }
    const assetClass = assetClassLabel(t.assetClass, t.sector);
    if (t.assetClass === "pesos") {
      // 1) Precios reales del instrumento en pesos (o de otro en pesos de la cartera) en la ventana.
      const pesoPeers = targets.filter((o) => o !== t && o.symbol && o.assetClass === "pesos").map((o) => o.symbol!);
      const own = t.symbol ? await computeShock(mcp, t.symbol, crisis, "pesos", log, { peers: pesoPeers }) : null;
      if (own) {
        if (own.proxy) proxies.push({ symbol: own.proxy, proxy: own.symbolUsed, source: "cartera" });
        notes.push(`${t.label}: shock de get_price_history de ${own.symbolUsed} (${own.first.date} → ${own.last.date})`);
        impacts.push({
          label: own.proxy ? `${t.label} (proxy: ${own.symbolUsed})` : t.label,
          ...(t.symbol ? { symbol: t.symbol } : {}),
          assetClass,
          shockPct: round(own.pct, 4),
          impact: { currency: "ARS", amount: round(t.value * own.pct, 2) },
          ...(own.proxy ? { proxy: true } : {}),
        });
        continue;
      }
      // 2) Sin historia propia (las LECAP/cauciones de hoy no existían): la pérdida del peso medida
      // con el dólar implícito (par bono en pesos / bono en dólares) de IOL en esa ventana.
      const d = await getDollar();
      if (!d) {
        impacts.push(noData(t, `sin precios en pesos ni del dólar implícito en ${crisis.name}`));
        continue;
      }
      const pesoPct = 1 / (1 + d.pct) - 1;
      const pair = d.pair.join("/");
      proxies.push({ symbol: t.symbol ?? t.label, proxy: `dólar implícito ${pair}` });
      notes.push(
        `${t.label}: sin historia de precios en IOL para la ventana; pérdida medida en dólares con el dólar implícito ` +
          `${pair} de get_price_history (${pctText(d.pct)} → el peso pierde ${pctText(pesoPct)})`,
      );
      impacts.push({
        label: `${t.label} (medido en dólares: dólar ${pair} ${pctText(d.pct)})`,
        ...(t.symbol ? { symbol: t.symbol } : {}),
        assetClass,
        shockPct: round(pesoPct, 4),
        impact: { currency: "ARS", amount: round(t.value * pesoPct, 2) },
        proxy: true,
      });
      continue;
    }

    const peers = targets.filter((o) => o !== t && o.symbol && o.assetClass === t.assetClass).map((o) => o.symbol!);
    const shock = t.symbol ? await computeShock(mcp, t.symbol, crisis, t.assetClass, log, { web: opts.web, peers }) : null;
    if (!shock) {
      impacts.push(noData(t, `ni el activo ni un comparable tienen precios en ${crisis.name}`));
      continue;
    }
    if (shock.proxy)
      proxies.push({
        symbol: shock.proxy,
        proxy: shock.symbolUsed,
        ...(shock.proxySource ? { source: shock.proxySource } : {}),
        ...(shock.citations?.length ? { citations: shock.citations } : {}),
      });
    impacts.push({
      label: shock.proxy ? `${t.label} (proxy: ${shock.symbolUsed})` : t.label,
      ...(t.symbol ? { symbol: t.symbol } : {}),
      assetClass,
      shockPct: round(shock.pct, 4),
      impact: { currency: "ARS", amount: round(t.value * shock.pct, 2) },
      ...(shock.proxy ? { proxy: true } : {}),
    });
  }

  // Una fila por objetivo, en orden: la opción del Recomendador viaja como clave de fila.
  targets.forEach((t, i) => {
    if (t.optionId && impacts[i]) impacts[i] = { ...impacts[i], optionId: t.optionId };
  });
  const value = targets.reduce((acc, t) => acc + t.value, 0);
  const amount = impacts.reduce((acc, i) => acc + i.impact.amount, 0);
  return {
    impacts,
    total: { pct: value ? round(amount / value, 4) : 0, amount: { currency: "ARS", amount: round(amount, 2) } },
    portfolioValue: { currency: "ARS", amount: round(value, 2) },
    notes,
    proxies,
    dollar: dollar ?? null,
    classes,
    unclassified,
  };
}
