import { useEffect, useState } from "react";

export type Lang = "es" | "en";
const KEY = "ulysses.lang";

function initial(): Lang {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "es" || q === "en") return q;
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "es" || saved === "en") return saved;
  } catch {
    // private mode
  }
  return "en";
}

/** The site language: ?lang=, then the saved choice, then English. */
export function useLang() {
  const [lang, setLang] = useState<Lang>(initial);
  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(KEY, lang);
    } catch {
      // private mode: lasts for this visit
    }
  }, [lang]);
  return { lang, setLang };
}
