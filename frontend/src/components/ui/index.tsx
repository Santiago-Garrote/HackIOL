import type { ButtonHTMLAttributes, ReactNode } from "react";
import { describeError } from "@/lib/api/errors";

/** Componentes visuales base. Usalos en vez de repetir clases. */

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[var(--radius-card)] bg-surface p-6 shadow-[var(--shadow-card)] ${className}`}>{children}</div>;
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-primary text-white hover:bg-primary-dark disabled:bg-[#d9dde0]",
  secondary: "border border-primary bg-surface text-primary hover:bg-primary-soft disabled:border-line disabled:text-muted",
  ghost: "text-primary hover:bg-primary-soft",
  danger: "bg-loss text-white hover:bg-loss/90",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-md px-5 py-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

type Tone = "neutral" | "gain" | "loss" | "warn" | "info";

const TONES: Record<Tone, string> = {
  neutral: "bg-canvas text-muted",
  gain: "bg-gain-soft text-gain",
  loss: "bg-loss-soft text-loss",
  warn: "bg-warn-soft text-warn",
  info: "bg-primary-soft text-primary-dark",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
}

/** Número con signo y color: el signo siempre se ve, el color acompaña. */
export function Delta({ value, children }: { value: number; children: ReactNode }) {
  const tone = value > 0 ? "text-gain" : value < 0 ? "text-loss" : "text-muted";
  return <span className={`tabular font-semibold ${tone}`}>{children}</span>;
}

export function Spinner({ label = "Cargando…" }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm text-muted">
      <span className="size-4 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden />
      {label}
    </span>
  );
}

/**
 * Error de una llamada: muestra el mensaje del backend tal cual.
 * Endpoint no desplegado → "no disponible todavía"; dato faltante o repregunta (400/422) → nota, no error.
 */
export function ErrorNote({ error }: { error: unknown }) {
  const { kind, message } = describeError(error);
  if (kind === "unavailable" || kind === "input") {
    return <p className="rounded-lg bg-warn-soft px-4 py-3 text-sm text-ink">{message}</p>;
  }
  return (
    <p className="rounded-lg bg-loss-soft px-4 py-3 text-sm text-loss">
      {kind === "offline" ? message : `Algo salió mal: ${message}`}
    </p>
  );
}
