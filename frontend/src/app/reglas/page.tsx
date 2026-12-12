import type { Metadata } from "next";
import { RulesView } from "@/components/reglas/RulesView";

export const metadata: Metadata = { title: "Reglas · Blindame" };

/** Reglas permanentes (#93): "mantené el efectivo ocioso en caución", con validación y confirmación. */
export default function ReglasPage() {
  return <RulesView />;
}
