import { useCallback, useEffect, useState } from "react";

export type Backdrop = "oceano" | "barco" | "sirenas" | "mastil" | "horizonte";
export type Theme = "claro" | "oscuro";
const BACKDROPS: Backdrop[] = ["oceano", "barco", "sirenas", "mastil", "horizonte"];
const THEMES: Theme[] = ["claro", "oscuro"];
export type AgentLang = "es" | "en";

export interface Prefs {
  backdrop: Backdrop;
  theme: Theme;
  /** Language the agent answers in. */
  agentLang: AgentLang;
}

// v2: the ocean became the default backdrop; older saved choices start over.
const KEY = "ulysses.prefs.v2";
const DEFAULTS: Prefs = { backdrop: "oceano", theme: "claro", agentLang: "es" };

/** The saved agent language, read at request time (no React state needed). */
export function savedAgentLang(): AgentLang {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>).agentLang === "en" ? "en" : "es";
  } catch {
    return "es";
  }
}

function load(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>;
    // Only the known keys: the old "agent" look (dot screen or card) is gone and is not written back.
    const saved: Prefs = {
      backdrop: raw.backdrop ?? DEFAULTS.backdrop,
      theme: raw.theme ?? DEFAULTS.theme,
      agentLang: raw.agentLang === "en" ? "en" : "es",
    };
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

  const set = useCallback(<K extends keyof Prefs>(key: K, value: Prefs[K]) => {
    const html = document.documentElement;
    // A theme or backdrop change cross-fades (View Transitions), except with reduced motion.
    if (key === "agentLang") {
      setPrefs((p) => ({ ...p, [key]: value }));
      return;
    }
    const swap = () => {
      html.dataset[key] = String(value);
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (html.dataset[key] !== String(value) && doc.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      doc.startViewTransition(swap);
    }
    setPrefs((p) => ({ ...p, [key]: value }));
  }, []);
  return { prefs, set };
}
