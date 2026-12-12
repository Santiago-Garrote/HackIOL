"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/client";
import { describeError } from "@/lib/api/errors";
import { parseRiskContextParam, RISK_CONTEXT_PARAM } from "@/lib/riskContext";
import type { Profile, RecommendResponse } from "@/lib/contracts";
import { useProfile } from "@/components/profile/ProfileProvider";
import { Button, Card, ErrorNote, Spinner } from "@/components/ui";
import { IntentForm } from "@/components/recomendador/IntentForm";
import { RecommendationResults } from "@/components/recomendador/RecommendationResults";
import { OriginBanner } from "@/components/recomendador/OriginBanner";
import { RiskContextBanner } from "@/components/recomendador/RiskContextBanner";
import { ManualIntentForm } from "@/components/recomendador/ManualIntentForm";

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; error: unknown; text: string }
  | { status: "done"; result: RecommendResponse; profile: Profile };

/**
 * Pantalla del Recomendador (#57): de "tengo tanto para tantos días" a un ranking de opciones.
 * `?desde=<traceId>` dice de qué decisión viene (por ejemplo, un stress test) y la traza
 * nueva queda enlazada a esa (#87). `?escenario=<RiskContext en JSON>` viene del botón
 * "Recomendar teniendo en cuenta este escenario" del stress test (#84) y viaja en el
 * pedido a `/recommend`.
 */
export default function RecomendadorPage() {
  // `useSearchParams` necesita un límite de Suspense para no frenar el prerender.
  return (
    <Suspense>
      <Recomendador />
    </Suspense>
  );
}

function Recomendador() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const fromTraceId = searchParams.get("desde") ?? undefined;
  const riskContext = parseRiskContextParam(searchParams.get(RISK_CONTEXT_PARAM));
  // `?q=` viene de la pregunta de Inicio: arranca comparando sin otro clic.
  const initialQuery = searchParams.get("q")?.trim() || "";
  const { profile } = useProfile();
  const [text, setText] = useState(initialQuery);
  const [state, setState] = useState<State>({ status: "idle" });
  // Si el usuario pide dos veces seguidas, solo mostramos la última respuesta.
  const lastRequest = useRef(0);

  async function recommend(query: string) {
    const requestId = ++lastRequest.current;
    setState({ status: "loading" });
    try {
      const result = await api.recommend({ text: query, profile, fromTraceId, ...(riskContext ? { riskContext } : {}) });
      if (requestId === lastRequest.current) setState({ status: "done", result, profile });
    } catch (error) {
      if (requestId === lastRequest.current) setState({ status: "error", error, text: query });
    }
  }

  /** Saca el escenario de la URL: la próxima recomendación ya no lo tiene en cuenta. */
  function removeRiskContext() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete(RISK_CONTEXT_PARAM);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  const started = useRef(false);
  useEffect(() => {
    if (!initialQuery || started.current) return;
    started.current = true;
    void recommend(initialQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-navy">¿Dónde pongo mi plata?</h2>
        <p className="text-sm text-muted">
          Te decimos qué opción te deja más plata al final, ya descontadas las comisiones, y por qué. Vos elegís.
        </p>
      </section>

      {fromTraceId && <OriginBanner traceId={fromTraceId} />}

      {riskContext && <RiskContextBanner riskContext={riskContext} onRemove={removeRiskContext} />}

      <Card>
        <IntentForm text={text} onTextChange={setText} onSubmit={recommend} loading={state.status === "loading"} />
      </Card>

      <div className="flex flex-col gap-6">
        {state.status === "loading" && (
          <Card className="flex justify-center py-10">
            <Spinner label="Comparando caución, LECAPs y dólar MEP con datos de IOL…" />
          </Card>
        )}

        {state.status === "error" && (
          <div role="alert" className="flex flex-col items-start gap-3">
            <ErrorNote error={state.error} />
            {/* Si el backend repregunta (422) o falta un dato, hay que cambiar el texto, no reintentar. */}
            {describeError(state.error).kind !== "input" && (
              <Button variant="secondary" onClick={() => recommend(state.text)}>
                Probar de nuevo
              </Button>
            )}
            <ManualIntentForm onSubmit={recommend} />
          </div>
        )}

        {state.status === "done" && <RecommendationResults result={state.result} profile={state.profile} />}
      </div>

      {/* Con opciones en pantalla, el stress test las compara en vez de la cartera (`?opciones=`). */}
      <Link
        href={
          state.status === "done" && state.result.options.length > 0
            ? `/stress?opciones=${state.result.options.map((o) => encodeURIComponent(o.id)).join(",")}`
            : "/stress"
        }
        className="self-start rounded-full text-base font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
      >
        {state.status === "done" && state.result.options.length > 0
          ? "¿Y si pasa algo? Probá un titular sobre estas opciones"
          : "¿Y si pasa algo? Probá un titular"}{" "}
        <span aria-hidden>→</span>
      </Link>
    </div>
  );
}
