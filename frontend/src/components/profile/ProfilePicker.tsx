"use client";

import { useProfile } from "./ProfileProvider";

/** Selector de perfil en el header. Versión mínima; la completa #59 (M1-A3). */
export function ProfilePicker() {
  const { profile } = useProfile();
  return <span className="text-sm text-white/80">Perfil: {profile}</span>;
}
