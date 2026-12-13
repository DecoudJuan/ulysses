import { useCallback, useEffect, useState } from "react";
import { savedLang } from "./lang";

export type Backdrop = "oceano" | "barco" | "sirenas" | "mastil" | "horizonte";
export type Theme = "claro" | "oscuro";
const BACKDROPS: Backdrop[] = ["oceano", "barco", "sirenas", "mastil", "horizonte"];
const THEMES: Theme[] = ["claro", "oscuro"];
export type AgentLang = "es" | "en";

export interface Prefs {
  backdrop: Backdrop;
  theme: Theme;
  /** Language the agent answers in, when the owner picked one explicitly. */
  agentLang: AgentLang;
  /** True while the agent simply follows the site language. */
  agentLangAuto: boolean;
}

// v2: the ocean became the default backdrop; older saved choices start over.
const KEY = "ulysses.prefs.v2";
const DEFAULTS: Prefs = { backdrop: "oceano", theme: "claro", agentLang: "es", agentLangAuto: true };

/**
 * The language the agent answers in, read at request time (no React state
 * needed). The agent follows the site language unless the owner picked one
 * explicitly in Ajustes; prefs saved before this existed carry no
 * `agentLangAuto` and so follow the site language too.
 */
export function savedAgentLang(): AgentLang {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>;
    if (raw.agentLangAuto === false) return raw.agentLang === "en" ? "en" : "es";
  } catch {
    // Blocked storage: the site language is still readable on its own.
  }
  return savedLang();
}

function load(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>;
    // Only the known keys: the old "agent" look (dot screen or card) is gone and is not written back.
    const saved: Prefs = {
      backdrop: raw.backdrop ?? DEFAULTS.backdrop,
      theme: raw.theme ?? DEFAULTS.theme,
      agentLang: raw.agentLang === "en" ? "en" : "es",
      agentLangAuto: raw.agentLangAuto !== false,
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
      // Picking a language here is an explicit choice: stop following the site.
      setPrefs((p) => ({ ...p, agentLang: value as AgentLang, agentLangAuto: false }));
      return;
    }
    if (key === "agentLangAuto") {
      setPrefs((p) => ({ ...p, agentLangAuto: Boolean(value) }));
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
