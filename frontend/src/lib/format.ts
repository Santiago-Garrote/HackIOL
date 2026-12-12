import type { Money } from "@/lib/contracts";

const ars = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const usd = new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat("es-AR", { style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero" });
const pctPlain = new Intl.NumberFormat("es-AR", { style: "percent", maximumFractionDigits: 2 });

export const formatMoney = (m: Money) => (m.currency === "ARS" ? ars : usd).format(m.amount);
export const formatARS = (n: number) => ars.format(n);
export const formatUSD = (n: number) => usd.format(n);
/** Con signo: "+2,1 %" o "−47,06 %". Para variaciones. */
export const formatChange = (decimal: number) => pct.format(decimal);
/** Sin signo. Para tasas. */
export const formatRate = (decimal: number) => pctPlain.format(decimal);
const quote = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Cotizaciones con centavos: "$ 1.642,48". */
export const formatQuote = (n: number) => quote.format(n);

/**
 * "12/08/2019". Una fecha sola (YYYY-MM-DD) se muestra tal cual, sin correrla por
 * zona horaria; un timestamp se muestra en hora de Buenos Aires.
 */
export const formatDate = (iso: string) => {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  return new Date(dateOnly ? `${iso}T00:00:00Z` : iso).toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: dateOnly ? "UTC" : "America/Argentina/Buenos_Aires",
  });
};
