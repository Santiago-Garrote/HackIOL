"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { PROFILES, type Profile } from "@/lib/contracts";

interface ProfileContextValue {
  profile: Profile;
  setProfile: (p: Profile) => void;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

const STORAGE_KEY = "blindame:perfil";
const DEFAULT_PROFILE: Profile = "moderado";

function isProfile(value: unknown): value is Profile {
  return typeof value === "string" && (PROFILES as string[]).includes(value);
}

/**
 * Perfil de riesgo elegido. Toda llamada al backend lo manda (#59), y el backend
 * se lo pasa a la IA como instrucción. Se guarda en localStorage para que no
 * haya que elegirlo de nuevo en cada visita.
 */
export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfileState] = useState<Profile>(DEFAULT_PROFILE);

  // Se lee después de montar: el servidor no conoce localStorage, así que el
  // primer render siempre usa el perfil por defecto y no hay desfase de hidratación.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza con un sistema externo (localStorage) una sola vez
      if (isProfile(saved)) setProfileState(saved);
    } catch {
      // localStorage bloqueado (modo privado, permisos): seguimos con el default.
    }
  }, []);

  const setProfile = useCallback((p: Profile) => {
    setProfileState(p);
    try {
      window.localStorage.setItem(STORAGE_KEY, p);
    } catch {
      // Sin persistencia; el perfil igual queda elegido en esta sesión.
    }
  }, []);

  const value = useMemo(() => ({ profile, setProfile }), [profile, setProfile]);
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("useProfile tiene que usarse dentro de <ProfileProvider>");
  return ctx;
}
