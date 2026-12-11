import { useEffect, useRef, useState } from "react";
import { Palette } from "lucide-react";
import type { AgentLook, Backdrop, Prefs, Theme } from "../lib/prefs";

const THEMES: { value: Theme; label: string }[] = [
  { value: "claro", label: "Claro" },
  { value: "oscuro", label: "Oscuro" },
];

const LOOKS: { value: AgentLook; label: string }[] = [
  { value: "puntos", label: "Pantalla de puntos" },
  { value: "tarjeta", label: "Tarjeta" },
];

const BACKDROPS: { value: Backdrop; label: string }[] = [
  { value: "oceano", label: "Bajo el agua" },
  { value: "barco", label: "El barco" },
  { value: "sirenas", label: "Las sirenas" },
  { value: "mastil", label: "El mástil" },
  { value: "horizonte", label: "Horizonte" },
]

/** Header button: how the agent looks and what is behind the panels. Saved in this browser. */
export function AppearancePanel({ prefs, onChange }: { prefs: Prefs; onChange: <K extends keyof Prefs>(k: K, v: Prefs[K]) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  return (
    <div className="debug" ref={ref}>
      <button
        className={`icon-btn icon-btn-lg${open ? " is-on" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-label="Apariencia"
        aria-expanded={open}
        title="Apariencia: tema, agente y fondo"
      >
        <Palette size={18} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {open && (
        <aside className="debug-panel appearance-panel in" aria-label="Apariencia">
          <div className="debug-head">
            <strong>Apariencia</strong>
            <button className="btn-ghost" onClick={() => setOpen(false)}>
              Cerrar
            </button>
          </div>
          <span className="debug-group">Tema</span>
          <div className="seg-toggle well" role="radiogroup" aria-label="Tema">
            {THEMES.map((t) => (
              <button
                key={t.value}
                role="radio"
                aria-checked={prefs.theme === t.value}
                className={prefs.theme === t.value ? "is-on" : ""}
                onClick={() => onChange("theme", t.value)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="debug-group">El agente</span>
          <div className="seg-toggle well" role="radiogroup" aria-label="Cómo se ve el agente">
            {LOOKS.map((l) => (
              <button
                key={l.value}
                role="radio"
                aria-checked={prefs.agent === l.value}
                className={prefs.agent === l.value ? "is-on" : ""}
                onClick={() => onChange("agent", l.value)}
              >
                {l.label}
              </button>
            ))}
          </div>
          <span className="debug-group">Fondo</span>
          <div className="backdrop-grid" role="radiogroup" aria-label="Fondo">
            {BACKDROPS.map((b) => (
              <button
                key={b.value}
                role="radio"
                aria-checked={prefs.backdrop === b.value}
                className={`backdrop-swatch${prefs.backdrop === b.value ? " is-on" : ""}`}
                onClick={() => onChange("backdrop", b.value)}
              >
                <span className={`backdrop-thumb thumb-${b.value}`} aria-hidden="true" />
                {b.label}
              </button>
            ))}
          </div>
        </aside>
      )}
    </div>
  );
}
