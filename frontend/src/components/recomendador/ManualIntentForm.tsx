"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui";

const TERMS = [7, 30, 60, 90];

/**
 * Plan B cuando la IA o el backend no entienden el pedido: monto, plazo y objetivo a mano.
 * Arma la frase en el formato más simple posible, así la entiende cualquier parser.
 */
export function ManualIntentForm({ onSubmit }: { onSubmit: (text: string) => void }) {
  const id = useId();
  const [amount, setAmount] = useState("1000000");
  const [term, setTerm] = useState(30);
  const [goal, setGoal] = useState<"pesos" | "dolares">("pesos");
  const value = Number(amount.replace(/\D/g, ""));
  const valid = value > 0;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    const money = `$${value.toLocaleString("es-AR")}`;
    onSubmit(goal === "dolares" ? `Quiero pasar ${money} a dólares` : `Tengo ${money} para ${term} días`);
  }

  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-3 rounded-[var(--radius-card)] bg-surface p-4 shadow-[var(--shadow-card)]">
      <p className="text-sm">
        <strong>¿No te entendimos?</strong> Completalo a mano: el ranking y los costos salen de IOL igual.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`${id}-m`}>
          Monto en pesos
          <input
            id={`${id}-m`}
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="tabular h-10 rounded-md border border-[#d6d6e2] px-3 font-normal focus:border-primary focus:outline-none"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`${id}-p`}>
          Plazo
          <select
            id={`${id}-p`}
            value={term}
            onChange={(e) => setTerm(Number(e.target.value))}
            disabled={goal === "dolares"}
            className="h-10 rounded-md border border-[#d6d6e2] bg-surface px-3 font-normal disabled:opacity-50"
          >
            {TERMS.map((t) => (
              <option key={t} value={t}>
                {t} días
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`${id}-o`}>
          Objetivo
          <select
            id={`${id}-o`}
            value={goal}
            onChange={(e) => setGoal(e.target.value as "pesos" | "dolares")}
            className="h-10 rounded-md border border-[#d6d6e2] bg-surface px-3 font-normal"
          >
            <option value="pesos">Que rinda en pesos</option>
            <option value="dolares">Pasar a dólares</option>
          </select>
        </label>
      </div>
      <Button type="submit" disabled={!valid} className="self-end">
        Comparar
      </Button>
    </form>
  );
}
