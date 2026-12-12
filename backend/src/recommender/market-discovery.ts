import type { McpClient } from "../mcp/types.js";
import { addStep } from "../traces/store.js";

/**
 * Qué instrumentos usa el Recomendador, elegidos con datos de IOL en vivo (nada fijo que se haga pasar
 * por dato real):
 *
 * - **Curvas** (`curve`): `get_yield_curves` lista las curvas de IOL y se elige por su id y nombre
 *   (pesos tasa fija soberana, pesos CER soberana, dólares soberana). Si el listado no trae una curva
 *   reconocible, se prueban los ids que IOL usó antes (`KNOWN_CURVE_IDS`) y solo sirven si
 *   `get_yield_curve` devuelve puntos.
 * - **Par de dólar** (`dollarPair`): los candidatos son los bonos de las curvas soberanas en dólares de
 *   IOL; si IOL no lista ninguna, una lista de bonos soberanos (`SOVEREIGN_USD_CANDIDATES`). Cada par
 *   (pesos / `D` para MEP, pesos / `C` para cable) se valida con `get_asset_quote`: las dos patas tienen
 *   que tener precio y volumen hoy. Gana el de más volumen nominal en su pata más chica. El símbolo
 *   en dólares sale de los símbolos relacionados de `get_asset_info` si IOL los informa.
 *
 * La elección (qué curva, qué par) se guarda unos minutos en el proceso; los precios se piden siempre
 * de nuevo. Cada elección queda en la traza con el motivo.
 */

export type CurveKind = "ars-fija" | "ars-cer" | "usd-soberana";
export type PairKind = "mep" | "ccl";

/** Ids que IOL usó para sus curvas en pesos (12/12/2026). Solo se usan si `get_yield_curves` no las identifica, y se validan. */
export const KNOWN_CURVE_IDS: Record<CurveKind, string[]> = {
  "ars-fija": ["ars-fija-soberana"],
  "ars-cer": ["ars-cer-soberana"],
  "usd-soberana": [],
};

/**
 * Bonos soberanos en dólares con par MEP (`D`) y cable (`C`) en BCBA. Solo se usan si IOL no lista una
 * curva soberana en dólares; cada uno se valida con cotización y volumen en vivo.
 */
export const SOVEREIGN_USD_CANDIDATES = ["AL29", "AL30", "AL35", "AE38", "AL41", "GD29", "GD30", "GD35", "GD38", "GD41", "GD46"];

const CURVE_LABEL: Record<CurveKind, string> = {
  "ars-fija": "pesos a tasa fija soberana (LECAP/BONCAP)",
  "ars-cer": "pesos CER soberana",
  "usd-soberana": "dólares soberana",
};

/** Los bonos soberanos argentinos operan en BCBA, el único mercado argentino del MCP. */
export const AR_MARKET = "BCBA" as const;
export const AR_TERM = "t1" as const;

const CHOICE_TTL_MS = 10 * 60_000;

/** Un punto de `get_yield_curve` (solo lo que usamos). */
export interface CurvePoint {
  ticker: string;
  state: "fitted" | "shown" | "invalid";
  days: number | null;
  maturity_date: string | null;
  tir: number | null;
  tna: number | null;
  final_amount: number | null;
  coupon_rate: number | null;
}

export interface YieldCurve {
  as_of?: string;
  settlement_date?: string;
  curve_id?: string;
  label?: string;
  points: CurvePoint[];
}

export interface CurveChoice {
  kind: CurveKind;
  curveId: string;
  label: string;
  source: "get_yield_curves" | "id conocido";
  reason: string;
  curve: YieldCurve;
}

export interface Quote {
  symbol: string;
  last: number;
  bid: number | null;
  ask: number | null;
  /** Nominales por lote, como lo informa IOL (en `get_asset_quote` o `get_asset_info`). */
  unitsPerLot: number;
  volume: number;
}

export interface DollarPair {
  kind: PairKind;
  base: string;
  usd: string;
  baseQuote: Quote;
  usdQuote: Quote;
  reason: string;
}

export type Found<T> = { ok: true; value: T } | { ok: false; reason: string };

interface PairChoice {
  base: string;
  usd: string;
  reason: string;
  at: number;
}

const curveChoices = new Map<CurveKind, { curveId: string; label: string; source: CurveChoice["source"]; reason: string; at: number }>();
const pairChoices = new Map<PairKind, PairChoice>();

/** Solo para tests. */
export function resetDiscoveryCache(): void {
  curveChoices.clear();
  pairChoices.clear();
}

/**
 * Descubre instrumentos para una recomendación (o una ruta). Memoriza cada consulta dentro de la
 * instancia: las opciones que corren en paralelo comparten la misma curva y el mismo par.
 */
export class MarketDiscovery {
  private memo = new Map<string, Promise<unknown>>();

  constructor(
    private readonly mcp: McpClient,
    private readonly traceId?: string,
    private readonly clock: () => number = Date.now,
  ) {}

  private once<T>(key: string, fn: () => Promise<T>): Promise<T> {
    let p = this.memo.get(key) as Promise<T> | undefined;
    if (!p) {
      p = fn();
      this.memo.set(key, p);
    }
    return p;
  }

  private trace(summary: string, detail?: unknown): void {
    if (this.traceId) addStep(this.traceId, "data", summary, detail);
  }

  /** Listado de curvas de IOL (`get_yield_curves`); `[]` si la tool falla o no trae nada reconocible. */
  listCurves(): Promise<Array<{ id: string; label: string; text: string; points?: CurvePoint[] }>> {
    return this.once("curves", async () => {
      try {
        return readCurveListing(await this.mcp.callTool("get_yield_curves", {}));
      } catch {
        return [];
      }
    });
  }

  curve(kind: CurveKind): Promise<Found<CurveChoice>> {
    return this.once(`curve:${kind}`, () => this.findCurve(kind));
  }

  private async fetchCurve(curveId: string): Promise<YieldCurve | null> {
    const raw = unwrap(await this.mcp.callTool("get_yield_curve", { curve_id: curveId }));
    if (!isRecord(raw) || !Array.isArray(raw.points) || raw.points.length === 0) return null;
    return raw as unknown as YieldCurve;
  }

  private async findCurve(kind: CurveKind): Promise<Found<CurveChoice>> {
    const cached = curveChoices.get(kind);
    if (cached && this.clock() - cached.at < CHOICE_TTL_MS) {
      const curve = await this.fetchCurve(cached.curveId).catch(() => null);
      if (curve) return this.chosenCurve(kind, cached.curveId, cached.label, cached.source, cached.reason, curve);
      curveChoices.delete(kind);
    }

    const errors: string[] = [];
    const tryFetch = (id: string) =>
      this.fetchCurve(id).catch((err: unknown) => {
        errors.push(`get_yield_curve(${id}): ${err instanceof Error ? err.message : String(err)}`);
        return null;
      });
    const listing = await this.listCurves();
    const matches = listing.filter((c) => matchesCurve(kind, c.text));
    for (const m of matches) {
      const curve = await tryFetch(m.id);
      if (!curve) continue;
      const reason =
        `IOL lista ${listing.length} curvas (get_yield_curves); "${m.label || m.id}" es la de ${CURVE_LABEL[kind]}` +
        (matches.length > 1 ? ` (también coincidían: ${matches.filter((x) => x !== m).map((x) => x.id).join(", ")})` : "");
      curveChoices.set(kind, { curveId: m.id, label: m.label, source: "get_yield_curves", reason, at: this.clock() });
      return this.chosenCurve(kind, m.id, m.label, "get_yield_curves", reason, curve);
    }

    for (const id of KNOWN_CURVE_IDS[kind]) {
      const curve = await tryFetch(id);
      if (!curve) continue;
      const label = typeof curve.label === "string" && curve.label ? curve.label : id;
      const reason =
        (listing.length
          ? `get_yield_curves no trajo una curva reconocible de ${CURVE_LABEL[kind]}`
          : "get_yield_curves no respondió o vino vacío") +
        `; se usó el id que IOL ya usaba ("${id}"), validado con get_yield_curve (${curve.points.length} puntos)`;
      curveChoices.set(kind, { curveId: id, label, source: "id conocido", reason, at: this.clock() });
      return this.chosenCurve(kind, id, label, "id conocido", reason, curve);
    }

    const reason =
      `IOL no tiene una curva de ${CURVE_LABEL[kind]} con puntos (get_yield_curves: ${listing.length} curvas)` +
      (errors.length ? `; ${errors.join("; ")}` : "");
    this.trace(`Curva de ${CURVE_LABEL[kind]}: sin datos`, { kind, listed: listing.map((c) => c.id), errors });
    return { ok: false, reason };
  }

  private chosenCurve(
    kind: CurveKind,
    curveId: string,
    label: string,
    source: CurveChoice["source"],
    reason: string,
    curve: YieldCurve,
  ): Found<CurveChoice> {
    const name = (typeof curve.label === "string" && curve.label) || label || curveId;
    this.trace(`Curva de ${CURVE_LABEL[kind]}: ${curveId}`, { kind, curveId, source, reason });
    return { ok: true, value: { kind, curveId, label: name, source, reason, curve } };
  }

  /** Cotización de un símbolo en BCBA t1, con el lote que informa IOL. Memorizada por instancia. */
  quote(symbol: string): Promise<Quote> {
    return this.once(`quote:${symbol}`, async () => {
      const raw = unwrap(await this.mcp.callTool("get_asset_quote", { symbol, market: AR_MARKET, term: AR_TERM }));
      const q = readQuote(symbol, raw);
      if (q.last == null) throw new Error(`IOL no devolvió un precio para ${symbol}`);
      const unitsPerLot = q.unitsPerLot ?? (await this.lotFromInfo(symbol));
      if (unitsPerLot == null) throw new Error(`IOL no informó cuántos nominales tiene un lote de ${symbol}`);
      return { symbol, last: q.last, bid: q.bid, ask: q.ask, unitsPerLot, volume: q.volume ?? 0 };
    });
  }

  private info(symbol: string): Promise<Record<string, unknown> | null> {
    return this.once(`info:${symbol}`, async () => {
      try {
        const raw = unwrap(await this.mcp.callTool("get_asset_info", { symbol, market: AR_MARKET }));
        return isRecord(raw) ? raw : null;
      } catch {
        return null;
      }
    });
  }

  private async lotFromInfo(symbol: string): Promise<number | null> {
    const info = await this.info(symbol);
    if (!info) return null;
    for (const k of ["units_per_lot", "lot", "lot_size", "lote"]) {
      const v = positive(info[k]);
      if (v != null) return v;
    }
    return null;
  }

  /** Bonos candidatos para el par: los de las curvas soberanas en dólares de IOL, o la lista de respaldo. */
  private async pairCandidates(): Promise<{ bases: string[]; source: string }> {
    const listing = await this.listCurves();
    const usdCurves = listing.filter((c) => matchesCurve("usd-soberana", c.text));
    const bases = new Set<string>();
    for (const c of usdCurves) {
      const points = c.points ?? (await this.fetchCurve(c.id).catch(() => null))?.points ?? [];
      for (const p of points) if (typeof p.ticker === "string" && p.state !== "invalid") bases.add(baseTicker(p.ticker));
    }
    if (bases.size) return { bases: [...bases], source: `bonos de las curvas en dólares de IOL (${usdCurves.map((c) => c.id).join(", ")})` };
    return {
      bases: SOVEREIGN_USD_CANDIDATES,
      source: "IOL no lista una curva soberana en dólares: candidatos de una lista de bonos soberanos, validados en vivo",
    };
  }

  /** Símbolo en dólares del par: el relacionado que informa `get_asset_info`, o la convención de IOL (`D` MEP, `C` cable). */
  private async usdSymbol(base: string, kind: PairKind): Promise<string> {
    const suffix = kind === "mep" ? "D" : "C";
    const info = await this.info(base);
    const related = info ? relatedSymbols(info) : [];
    const match = related.find((s) => s === `${base}${suffix}`);
    return match ?? `${base}${suffix}`;
  }

  dollarPair(kind: PairKind): Promise<Found<DollarPair>> {
    return this.once(`pair:${kind}`, () => this.findPair(kind));
  }

  private async findPair(kind: PairKind): Promise<Found<DollarPair>> {
    const name = kind === "mep" ? "MEP" : "CCL";
    const cached = pairChoices.get(kind);
    if (cached && this.clock() - cached.at < CHOICE_TTL_MS) {
      const legs = await Promise.all([this.quote(cached.base), this.quote(cached.usd)]).catch(() => null);
      if (legs && legs[0].volume > 0 && legs[1].volume > 0) {
        const reason = `${cached.reason} (elegido hace ${Math.round((this.clock() - cached.at) / 60_000)} min; precios de ahora)`;
        this.trace(`Par ${name}: ${cached.base}/${cached.usd}`, { kind, base: cached.base, usd: cached.usd, reason });
        return { ok: true, value: { kind, base: cached.base, usd: cached.usd, baseQuote: legs[0], usdQuote: legs[1], reason } };
      }
      pairChoices.delete(kind);
    }

    const { bases, source } = await this.pairCandidates();
    const tried: Array<{ base: string; usd?: string; reason: string }> = [];
    const valid = (
      await Promise.all(
        bases.map(async (base) => {
          const usd = kind === "mep" ? `${base}D` : `${base}C`;
          try {
            const [b, u] = await Promise.all([this.quote(base), this.quote(usd)]);
            if (!(b.volume > 0) || !(u.volume > 0)) {
              tried.push({ base, usd, reason: `sin volumen hoy (${base}: ${b.volume}, ${usd}: ${u.volume})` });
              return null;
            }
            return { base, usd, b, u, volume: Math.min(b.volume, u.volume) };
          } catch (err) {
            tried.push({ base, usd, reason: err instanceof Error ? err.message : String(err) });
            return null;
          }
        }),
      )
    ).filter((x): x is NonNullable<typeof x> => x != null);

    if (!valid.length) {
      const reason = `ningún bono candidato tiene cotización con volumen hoy en pesos y en ${kind === "mep" ? "dólar MEP" : "dólar cable"}`;
      this.trace(`Par ${name}: sin datos`, { kind, source, tried });
      return { ok: false, reason };
    }
    valid.sort((a, b) => b.volume - a.volume);
    const best = valid[0]!;
    // Si IOL informa los símbolos relacionados y el de dólares es otro, se usa el de IOL (validado igual).
    const usd = await this.usdSymbol(best.base, kind);
    let usdQuote = best.u;
    if (usd !== best.usd) {
      const q = await this.quote(usd).catch(() => null);
      if (q && q.volume > 0) usdQuote = q;
    }
    const reason =
      `${best.base}/${usdQuote.symbol}: el par con más volumen hoy (${best.volume.toLocaleString("es-AR")} nominales en la pata más chica) ` +
      `entre ${valid.length} con cotización válida; candidatos: ${source}`;
    pairChoices.set(kind, { base: best.base, usd: usdQuote.symbol, reason, at: this.clock() });
    this.trace(`Par ${name}: ${best.base}/${usdQuote.symbol}`, {
      kind,
      reason,
      ranking: valid.map((v) => ({ base: v.base, usd: v.usd, volume: v.volume })),
      discarded: tried,
    });
    return { ok: true, value: { kind, base: best.base, usd: usdQuote.symbol, baseQuote: best.b, usdQuote, reason } };
  }
}

/** "AL30D" → "AL30", "GD30C" → "GD30"; los demás quedan igual. */
export function baseTicker(ticker: string): string {
  const t = ticker.trim().toUpperCase();
  return /^[A-Z]{2}\d{2}[DC]$/.test(t) ? t.slice(0, -1) : t;
}

export function matchesCurve(kind: CurveKind, text: string): boolean {
  const t = text.toLowerCase();
  const sovereign = /sob|sov/.test(t);
  if (!sovereign) return false;
  const pesos = /\bars\b|peso/.test(t);
  if (kind === "ars-fija") return pesos && /fija|fixed/.test(t);
  if (kind === "ars-cer") return pesos && /\bcer\b/.test(t);
  return /\busd\b|d[oó]lar/.test(t) && !pesos && !/linked|\bcer\b|fija|fixed/.test(t);
}

/** `get_yield_curves`: lista, `{ curves: [...] }`, `{ result: [...] }` u objeto por id. */
export function readCurveListing(raw: unknown): Array<{ id: string; label: string; text: string; points?: CurvePoint[] }> {
  let v = unwrap(raw);
  if (isRecord(v)) {
    const list = ["curves", "items", "data", "yield_curves"].map((k) => (v as Record<string, unknown>)[k]).find(Array.isArray);
    v = list ?? Object.entries(v).map(([id, c]) => (isRecord(c) ? { curve_id: id, ...c } : null));
  }
  if (!Array.isArray(v)) return [];
  return v.filter(isRecord).flatMap((c) => {
    const id = [c.curve_id, c.id, c.curveId].find((x): x is string => typeof x === "string" && x.length > 0);
    if (!id) return [];
    const label = [c.label, c.name, c.description].find((x): x is string => typeof x === "string") ?? "";
    const text = [id, label, c.short, c.currency, c.description].filter((x) => typeof x === "string").join(" ");
    return [{ id, label, text, ...(Array.isArray(c.points) && c.points.length ? { points: c.points as CurvePoint[] } : {}) }];
  });
}

/** Lo que usamos de `get_asset_quote`. Precios por lote; `null` si IOL no lo informa. */
export function readQuote(symbol: string, raw: unknown) {
  const q = isRecord(raw) ? raw : {};
  const trade = isRecord(q.trade) ? q.trade : {};
  const lot = isRecord(trade.lot_price) ? positive(trade.lot_price.value) : positive(trade.lot_price);
  const level = (levels: unknown) => (Array.isArray(levels) && isRecord(levels[0]) ? positive(levels[0].price) : null);
  const volume = positive(trade.total_nominal_volume) ?? positive(trade.volume) ?? positive(q.volume);
  return {
    symbol,
    last: lot,
    bid: level(q.bids),
    ask: level(q.asks),
    unitsPerLot: positive(trade.units_per_lot) ?? positive(q.units_per_lot),
    volume,
  };
}

function relatedSymbols(info: Record<string, unknown>): string[] {
  const raw = info.related_symbols ?? info.related ?? info.pairs;
  const list = Array.isArray(raw) ? raw : isRecord(raw) ? Object.values(raw) : [];
  return list
    .map((x) => (typeof x === "string" ? x : isRecord(x) ? (x.symbol ?? x.ticker) : undefined))
    .filter((x): x is string => typeof x === "string")
    .map((s) => s.toUpperCase());
}

export function positive(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function unwrap(raw: unknown): unknown {
  return isRecord(raw) && "result" in raw ? raw.result : raw;
}
