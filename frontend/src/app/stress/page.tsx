"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/client";
import type { StressResponse } from "@/lib/contracts";
import { useProfile } from "@/components/profile/ProfileProvider";
import { HeadlineForm } from "@/components/stress/HeadlineForm";
import { StressResults } from "@/components/stress/StressResults";
import { Button, Card, ErrorNote, Spinner } from "@/components/ui";

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "done"; result: StressResponse; comparingOptions: boolean };

/** Parámetro de la URL con los ids de opciones del Recomendador a estresar, separados por coma. */
const OPTIONS_PARAM = "opciones";
/** Titular opcional para arrancar sin otro clic. */
const HEADLINE_PARAM = "titular";

/**
 * Stress test (#58): un titular → hasta 3 situaciones argentinas parecidas → qué le pasaría a tu cartera.
 * `?opciones=<id1>,<id2>` (desde el Recomendador) estresa esas opciones en vez de la cartera.
 */
export default function StressPage() {
  // `useSearchParams` necesita un límite de Suspense para no frenar el prerender.
  return (
    <Suspense>
      <Stress />
    </Suspense>
  );
}

function Stress() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { profile } = useProfile();
  const optionIds = (searchParams.get(OPTIONS_PARAM) ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const initialHeadline = searchParams.get(HEADLINE_PARAM)?.trim() || "";
  const [state, setState] = useState<State>({ status: "idle" });
  // Si el usuario pide otro titular antes de que vuelva el anterior, gana el último.
  const lastRequest = useRef(0);

  async function runStress(headline: string) {
    const requestId = ++lastRequest.current;
    const comparingOptions = optionIds.length > 0;
    setState({ status: "loading" });
    try {
      const result = await api.stress({ headline, profile, ...(comparingOptions ? { optionIds } : {}) });
      if (requestId === lastRequest.current) setState({ status: "done", result, comparingOptions });
    } catch (error) {
      if (requestId === lastRequest.current) setState({ status: "error", error });
    }
  }

  /** Vuelve a estresar la cartera: saca las opciones de la URL. */
  function switchToPortfolio() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete(OPTIONS_PARAM);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    lastRequest.current++;
    setState({ status: "idle" });
  }

  const started = useRef(false);
  useEffect(() => {
    if (!initialHeadline || started.current) return;
    started.current = true;
    void runStress(initialHeadline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialHeadline]);

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-xl font-semibold text-navy">¿Y si pasa esto?</h2>
        <p className="mt-1 text-sm text-muted">
          Cómo le fue a {optionIds.length > 0 ? "cada opción" : "tu cartera"} en situaciones parecidas, con precios reales de IOL.
        </p>
      </section>

      {optionIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary-soft px-4 py-3">
          <p className="text-sm font-semibold text-primary-dark">
            Comparando {optionIds.length} {optionIds.length === 1 ? "opción" : "opciones"} del Recomendador
          </p>
          <Button variant="secondary" onClick={switchToPortfolio}>
            Usar mi cartera
          </Button>
        </div>
      )}

      <Card>
        <HeadlineForm loading={state.status === "loading"} onSubmit={runStress} initialHeadline={initialHeadline} />
      </Card>

      <section aria-live="polite" aria-busy={state.status === "loading"} className="flex flex-col gap-6">
        {state.status === "loading" && (
          <Card className="flex items-center justify-center py-10">
            <Spinner label="Buscando situaciones parecidas…" />
          </Card>
        )}
        {state.status === "error" && <ErrorNote error={state.error} />}
        {state.status === "done" && <StressResults result={state.result} comparingOptions={state.comparingOptions} />}
      </section>
    </div>
  );
}
