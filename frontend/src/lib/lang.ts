import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "es" | "en";
const KEY = "ulysses.lang";

function read(): Lang | null {
  // Guarded for node: the tests import modules that read the language without
  // a window, and an unguarded `location` throws there.
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (q === "es" || q === "en") return q;
  } catch {
    // no location (node): fall through to storage
  }
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "es" || saved === "en") return saved;
  } catch {
    // private mode, or no storage
  }
  return null;
}

function initial(): Lang {
  return read() ?? "en";
}

/**
 * The site language outside React: `?lang=`, then the saved choice, then
 * English. Read at request time by the agent, which follows the site language
 * unless the owner set one explicitly (see `lib/prefs.ts`).
 */
export function savedLang(): Lang {
  return initial();
}

interface LangValue {
  lang: Lang;
  setLang: (l: Lang) => void;
}

const LangCtx = createContext<LangValue | null>(null);

/** The state and the effects, run only where no provider owns them. */
function useOwnLang(enabled: boolean): LangValue {
  const [lang, setLang] = useState<Lang>(initial);
  useEffect(() => {
    if (!enabled) return;
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(KEY, lang);
    } catch {
      // private mode: lasts for this visit
    }
  }, [lang, enabled]);
  return { lang, setLang };
}

/**
 * Wraps a tree so every component below shares one language. Without it
 * `useLang` still works on its own, which is what the landing and the legal
 * pages did before the demo needed a tree-wide switch.
 */
export function LangProvider({ children }: { children: ReactNode }) {
  const value = useOwnLang(true);
  return createElement(LangCtx.Provider, { value }, children);
}

/** The site language: the provider's when there is one, otherwise its own. */
export function useLang(): LangValue {
  const ctx = useContext(LangCtx);
  // Called unconditionally so the hook order never changes; it owns no effects
  // when a provider is already keeping <html lang> and storage up to date.
  const own = useOwnLang(ctx === null);
  return ctx ?? own;
}
