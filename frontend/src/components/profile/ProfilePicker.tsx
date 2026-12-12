"use client";

import { useId } from "react";
import { PROFILES, type Profile } from "@/lib/contracts";
import { useProfile } from "./ProfileProvider";

const OPTIONS: Record<Profile, { label: string; hint: string }> = {
  conservador: { label: "Conservador", hint: "Priorizo no perder plata" },
  moderado: { label: "Moderado", hint: "Acepto algo de riesgo" },
  agresivo: { label: "Agresivo", hint: "Busco más rendimiento" },
};

/**
 * Selector de perfil de riesgo para el header (#59). Es un grupo de radios
 * nativos con forma de control segmentado: se navega con Tab y flechas, y cada
 * opción lleva su pista como descripción accesible y como tooltip.
 */
export function ProfilePicker({ className = "" }: { className?: string }) {
  const { profile, setProfile } = useProfile();
  const id = useId();
  const labelId = `${id}-label`;

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <span id={labelId} className="text-xs font-semibold text-white/75">
        Tu perfil
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className="flex rounded-full bg-white/10 p-0.5">
        {PROFILES.map((p) => {
          const { label, hint } = OPTIONS[p];
          const inputId = `${id}-${p}`;
          const hintId = `${inputId}-hint`;
          return (
            <div key={p} className="relative">
              <input
                type="radio"
                id={inputId}
                name={`${id}-perfil`}
                value={p}
                checked={profile === p}
                onChange={() => setProfile(p)}
                aria-describedby={hintId}
                className="peer sr-only"
              />
              <label
                htmlFor={inputId}
                title={hint}
                className="block cursor-pointer select-none rounded-full px-2.5 py-1 text-sm text-white/80 sm:px-3 transition-colors hover:bg-white/10 hover:text-white peer-checked:bg-primary peer-checked:font-semibold peer-checked:text-white peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-white"
              >
                {label}
              </label>
              <span id={hintId} className="sr-only">
                {hint}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
