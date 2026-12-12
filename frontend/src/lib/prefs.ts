import { useCallback, useEffect, useState } from "react";

export type AgentLook = "puntos" | "tarjeta";
export type Backdrop = "oceano" | "barco" | "sirenas" | "mastil" | "horizonte";
export type Theme = "claro" | "oscuro";
const BACKDROPS: Backdrop[] = ["oceano", "barco", "sirenas", "mastil", "horizonte"];
const THEMES: Theme[] = ["claro", "oscuro"];

export interface Prefs {
  agent: AgentLook;
  backdrop: Backdrop;
  theme: Theme;
}

// v2: the ocean became the default backdrop; older saved choices start over.
const KEY = "ulysses.prefs.v2";
const DEFAULTS: Prefs = { agent: "puntos", backdrop: "oceano", theme: "claro" };

function load(): Prefs {
  try {
    const saved = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>) };
    // A backdrop that no longer exists (the old wood, quartz or black) falls back to the ocean.
    if (!BACKDROPS.includes(saved.backdrop)) saved.backdrop = "oceano";
    if (!THEMES.includes(saved.theme)) saved.theme = "claro";
    return saved;
  } catch {
    return DEFAULTS;
  }
}

/**
 * Look preferences, kept in this browser. The backdrop and the theme are set on
 * <html data-backdrop data-theme>; index.html sets both before the first paint.
 */
export function usePrefs() {
  const [prefs, setPrefs] = useState<Prefs>(load);

  useEffect(() => {
    document.documentElement.dataset.backdrop = prefs.backdrop;
    document.documentElement.dataset.theme = prefs.theme;
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      // Private mode: the choice lasts for this visit only.
    }
  }, [prefs]);

  const set = useCallback(<K extends keyof Prefs>(key: K, value: Prefs[K]) => setPrefs((p) => ({ ...p, [key]: value })), []);
  return { prefs, set };
}
