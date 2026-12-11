import { useCallback, useEffect, useState } from "react";

export type AgentLook = "puntos" | "tarjeta";
export type Backdrop = "negro" | "nogal" | "fresno" | "cuarzo";

export interface Prefs {
  agent: AgentLook;
  backdrop: Backdrop;
}

const KEY = "ulysses.prefs.v1";
const DEFAULTS: Prefs = { agent: "puntos", backdrop: "nogal" };

function load(): Prefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>) };
  } catch {
    return DEFAULTS;
  }
}

/** Look preferences, kept in this browser. The backdrop is set on <html data-backdrop>. */
export function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(load);

  useEffect(() => {
    document.documentElement.dataset.backdrop = prefs.backdrop;
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      // Private mode: the choice lasts for this visit only.
    }
  }, [prefs]);

  const set = useCallback(<K extends keyof Prefs>(key: K, value: Prefs[K]) => setPrefs((p) => ({ ...p, [key]: value })), []);
  return { prefs, set };
}
