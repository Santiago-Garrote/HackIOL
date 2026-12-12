/**
 * Calendario de cobros (#94): cupones, amortizaciones, vencimientos y dividendos que
 * vienen para lo que tenés en cartera.
 *
 * Camino en vivo: `get_next_corporate_events` por ticker (fecha ex y fecha de pago).
 * El mock usa fechas de los prospectos. Funciones puras, testeables con `node --test`.
 */
import type { Profile } from "@/lib/contracts";
import type { CorporateEvent, ModuleTraceRequest, Position } from "./types";

export interface CollectionItem {
  symbol: string;
  description: string;
  type: CorporateEvent["type"];
  paymentDate: string;
  /** Días corridos desde hoy hasta el pago. */
  daysUntil: number;
  /** Lo que cobrarías con tu tenencia, en pesos. Sin valor si no se anunció el monto. */
  estimatedAmount?: number;
  source: string;
}

export const COLLECTION_LABEL: Record<CorporateEvent["type"], string> = {
  cupon: "Cupón",
  amortizacion: "Amortización",
  vencimiento: "Vencimiento",
  dividendo: "Dividendo",
};

const DAY_MS = 86_400_000;
const toUtcDay = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

const ars = (n: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n);
const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Los cobros que vienen para lo que tenés, del más cercano al más lejano. Ignora los
 * de activos que no tenés y los que ya pasaron. `today` es YYYY-MM-DD.
 */
export function upcomingCollections(positions: Position[], events: CorporateEvent[], today: string): CollectionItem[] {
  const now = toUtcDay(today);
  const items: CollectionItem[] = [];
  for (const e of events) {
    const p = positions.find((x) => x.symbol === e.symbol && x.quantity > 0);
    if (!p) continue;
    const daysUntil = Math.round((toUtcDay(e.paymentDate) - now) / DAY_MS);
    if (daysUntil < 0) continue;
    items.push({
      symbol: e.symbol,
      description: p.description,
      type: e.type,
      paymentDate: e.paymentDate,
      daysUntil,
      estimatedAmount: e.amountPerUnit === undefined ? undefined : e.amountPerUnit * p.quantity,
      source: e.source,
    });
  }
  return items.sort((a, b) => a.daysUntil - b.daysUntil || a.symbol.localeCompare(b.symbol) || a.type.localeCompare(b.type));
}

/** Tenencias sin ningún cobro a la vista (por ejemplo, acciones sin dividendo anunciado). */
export function withoutCollections(positions: Position[], items: CollectionItem[]): Position[] {
  return positions.filter((p) => p.quantity > 0 && !items.some((i) => i.symbol === p.symbol));
}

/** Total estimado de los cobros con monto conocido. */
export const totalEstimated = (items: CollectionItem[]) => items.reduce((acc, i) => acc + (i.estimatedAmount ?? 0), 0);

/** Lo que queda en la traza cuando el usuario elige planear qué hacer con un cobro. */
export function collectionTraceRequest(item: CollectionItem, all: CollectionItem[], profile: Profile): ModuleTraceRequest {
  const label = COLLECTION_LABEL[item.type].toLowerCase();
  const same = (i: CollectionItem) => i.symbol === item.symbol && i.type === item.type && i.paymentDate === item.paymentDate;
  const amount = item.estimatedAmount === undefined ? "un monto a confirmar" : `unos ${ars(item.estimatedAmount)}`;
  return {
    module: "cobros",
    profile,
    trigger: `Elegiste planear el cobro de ${label} de ${item.symbol} del ${day(item.paymentDate)} (en ${item.daysUntil} días)`,
    data: { summary: "Tu cartera y los próximos pagos de cada activo", tools: ["get_portfolio", "get_next_corporate_events"] },
    reasoning: [
      `${item.symbol} paga ${label} el ${day(item.paymentDate)}: con tu tenencia son ${amount} (dato: ${item.source}).`,
      "Esa plata entra a tu cuenta y, si no hacés nada, queda quieta en pesos.",
      "Te llevamos al Recomendador para comparar dónde ponerla desde ese día. Vos elegís.",
    ],
    alternatives: all.slice(0, 5).map((i) => ({
      label: `${COLLECTION_LABEL[i.type]} ${i.symbol} · ${day(i.paymentDate)}`,
      value: i.estimatedAmount === undefined ? "monto a confirmar" : ars(i.estimatedAmount),
      verdict: same(i) ? ("elegida" as const) : ("posible" as const),
      why: same(i) ? "Es el que elegiste planear." : "También viene, podés planearlo después.",
    })),
    decision: { summary: `Planear el cobro de ${item.symbol} en el Recomendador`, why: "Para que la plata no quede quieta cuando entre." },
  };
}
