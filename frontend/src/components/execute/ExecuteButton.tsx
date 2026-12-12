"use client";

import type { Option } from "@/lib/contracts";
import { Button } from "@/components/ui";
import { useProfile } from "@/components/profile/ProfileProvider";
import { ExecuteDialog } from "./ExecuteDialog";
import { useExecuteFlow } from "./useExecuteFlow";

/**
 * Botón "Ejecutar" de una opción. Abre el flujo validar → revisar costo y riesgos →
 * confirmar → ejecutar. Nada se manda a IOL sin validar y sin el OK del usuario.
 */
export function ExecuteButton({ option }: { option: Option }) {
  const { profile } = useProfile();
  const flow = useExecuteFlow(option, profile);
  const open = flow.phase.name !== "idle";

  return (
    <>
      <Button onClick={flow.start} aria-haspopup="dialog" aria-label={`Ejecutar ${option.title}`}>
        Ejecutar
      </Button>
      {open && <ExecuteDialog option={option} flow={flow} onClose={flow.reset} />}
    </>
  );
}
