import { modulesApi } from "@/lib/api/modules";

/** Valuación en pesos de los títulos de la cartera (`GET /portfolio`: cantidad × precio de IOL). */
export async function loadHoldingsArs(): Promise<number> {
  const { positions } = await modulesApi.getPortfolio();
  return positions.reduce((sum, p) => sum + p.quantity * p.price, 0);
}
