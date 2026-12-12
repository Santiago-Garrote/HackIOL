"use client";

import { useEffect, useState } from "react";

export type Load<T> = { status: "loading" } | { status: "ok"; data: T } | { status: "error"; error: unknown };

/** Carga asíncrona; mientras el resultado no corresponda a los deps actuales, está "loading". */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): Load<T> {
  const key = JSON.stringify(deps);
  const [state, setState] = useState<{ key: string; result: Load<T> } | null>(null);
  useEffect(() => {
    let alive = true;
    fn().then(
      (data) => alive && setState({ key, result: { status: "ok", data } }),
      (error) => alive && setState({ key, result: { status: "error", error } }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state && state.key === key ? state.result : { status: "loading" };
}
