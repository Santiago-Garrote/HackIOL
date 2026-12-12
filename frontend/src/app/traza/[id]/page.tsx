import type { Metadata } from "next";
import { TracePageView } from "@/components/trace/TracePageView";

export const metadata: Metadata = { title: "Cómo decidimos · Blindame" };

/**
 * Los ids de traza se conocen recién al pedir la página, y el header del layout lee
 * `usePathname()` fuera de `<Suspense>`: con Cache Components eso bloquea el prerender.
 * Esta ruta se arma por pedido.
 */
export const instant = false;

/** Traza de una recomendación, stress test o ejecución (#78). En Next 16 `params` es una promesa. */
export default async function TracePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TracePageView traceId={id} />;
}
