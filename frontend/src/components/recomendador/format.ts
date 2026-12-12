import type { Money } from "@/lib/contracts";
import { formatMoney } from "@/lib/format";

/** "+$ 12.345" o "−$ 12.345": el signo siempre se ve, aunque el color no se distinga. */
export function formatSignedMoney(m: Money): string {
  const sign = m.amount > 0 ? "+" : m.amount < 0 ? "−" : "";
  return `${sign}${formatMoney({ ...m, amount: Math.abs(m.amount) })}`;
}

const dateTime = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Argentina/Buenos_Aires",
});

/** "12/12/2026, 12:54" en hora de Buenos Aires. */
export function formatAsOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dateTime.format(d);
}

export function formatDays(days: number): string {
  return days === 1 ? "1 día" : `${days} días`;
}

const dollarQuote = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Cotización del dólar en pesos, con centavos: "$ 1.642,48". */
export const formatDollarQuote = (n: number) => dollarQuote.format(n);
