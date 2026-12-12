"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/api/client";
import type { StressResponse } from "@/lib/contracts";
import { useProfile } from "@/components/profile/ProfileProvider";
import { HeadlineForm } from "@/components/stress/HeadlineForm";
import { StressResults } from "@/components/stress/StressResults";
import { Card, ErrorNote, Spinner } from "@/components/ui";

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "done"; result: StressResponse };

/** Stress test (#58): un titular → la crisis argentina más parecida → qué le pasaría a tu cartera. */
export default function StressPage() {
  const { profile } = useProfile();
  const [state, setState] = useState<State>({ status: "idle" });
  // Si el usuario pide otro titular antes de que vuelva el anterior, gana el último.
  const lastRequest = useRef(0);

  async function runStress(headline: string) {
    const requestId = ++lastRequest.current;
    setState({ status: "loading" });
    try {
      const result = await api.stress({ headline, profile });
      if (requestId === lastRequest.current) setState({ status: "done", result });
    } catch (error) {
      if (requestId === lastRequest.current) setState({ status: "error", error });
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <section>
        <p className="text-sm font-semibold text-primary">Stress test</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-navy sm:text-4xl">¿Y si pasa esto?</h1>
        <p className="mt-2 max-w-2xl text-muted">
          Escribí una noticia y te mostramos qué le pasó a cada activo de tu cartera en la crisis argentina más parecida. No
          adivinamos el futuro: usamos precios reales de lo que ya pasó.
        </p>
      </section>

      <Card>
        <HeadlineForm loading={state.status === "loading"} onSubmit={runStress} />
      </Card>

      <section aria-live="polite" aria-busy={state.status === "loading"} className="flex flex-col gap-6">
        {state.status === "loading" && (
          <Card className="flex items-center justify-center py-10">
            <Spinner label="Buscando la crisis más parecida…" />
          </Card>
        )}
        {state.status === "error" && <ErrorNote error={state.error} />}
        {state.status === "done" && <StressResults result={state.result} />}
      </section>
    </div>
  );
}
