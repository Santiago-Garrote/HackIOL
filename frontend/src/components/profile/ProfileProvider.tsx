"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { Profile } from "@/lib/contracts";

interface ProfileContextValue {
  profile: Profile;
  setProfile: (p: Profile) => void;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

/** Perfil de riesgo elegido. Toda llamada al backend lo manda (#59). */
export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile>("moderado");
  return <ProfileContext.Provider value={{ profile, setProfile }}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("useProfile tiene que usarse dentro de <ProfileProvider>");
  return ctx;
}
