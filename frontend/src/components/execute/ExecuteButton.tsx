"use client";

import type { Option } from "@/lib/contracts";
import { Button } from "@/components/ui";

/**
 * Botón "Ejecutar" de una opción. Las pantallas lo usan tal cual; el flujo
 * validar → costo → confirmar → ejecutar lo implementa #62 (M1-A5) acá adentro.
 */
export function ExecuteButton({ option }: { option: Option }) {
  return (
    <Button disabled title="Pendiente (#62)" aria-label={`Ejecutar ${option.title}`}>
      Ejecutar
    </Button>
  );
}
