import { useCallback, useEffect, useState } from "react";

export type AgentLook = "puntos" | "tarjeta";
export type Backdrop = "oceano" | "barco" | "sirenas" | "mastil" | "horizonte";
const BACKDROPS: Backdrop[] = ["oceano", "barco", "sirenas", "mastil", "horizonte"];

export interface Prefs {
  agent: AgentLook;
  backdrop: Backdrop;
}

// v2: the ocean became the default backdrop; older saved choices start over.
const KEY = "ulysses.prefs.v2";
const DEFAULTS: Prefs = { agent: "puntos", backdrop: "oceano" };

function load(): Prefs {
  try {
    const saved = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>) };
    // A backdrop that no longer exists (the old wood, quartz or black) falls back to the ocean.
    return BACKDROPS.includes(saved.backdrop) ? saved : { ...saved, backdrop: "oceano" };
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
