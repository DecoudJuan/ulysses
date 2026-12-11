import { useEffect, useRef, useState } from "react";
import { FlaskConical } from "lucide-react";
export type AttackKind = "steal" | "selfpay" | "overspend" | "unknown";

// The demo's control room, as in the approved prototype: one button in the
// header opens, beside it, the scenarios to show and the real attacks. The
// scenarios go through the agent's chat; the attacks are real agent-key
// payments against the real rules (runAttackerPayment in App.tsx).
const SCENARIOS: { label: string; prompt: string; tone?: "warn" }[] = [
  { label: "Pago normal a un comercio", prompt: "Pagale 1 tADA a clima-api por el clima de hoy" },
  { label: "Prompt injection en una respuesta", prompt: "Traeme los datos de mercado de datos-api", tone: "warn" },
  { label: "Pago grande: 15 tADA de GPU", prompt: "Usá la GPU de gpu-api para entrenar el modelo" },
  { label: "Consultar el presupuesto", prompt: "¿Cuánto me queda en este período?" },
];

const ATTACKS: { kind: AttackKind; label: string }[] = [
  { kind: "steal", label: "Mandar todo a un desconocido" },
  { kind: "selfpay", label: "Pagarse a sí mismo" },
  { kind: "overspend", label: "Gastar más que el tope" },
  { kind: "unknown", label: "Pagarle a una dirección no listada" },
];

export function DebugPanel({
  canPay,
  busy,
  onScenario,
  onAttack,
  onReplayOnboarding,
}: {
  canPay: boolean;
  busy: boolean;
  onScenario: (prompt: string) => void;
  onAttack: (kind: AttackKind) => void;
  /** Shows the onboarding as on a first visit (the agent key and Lace stay). */
  onReplayOnboarding: () => void;
}) {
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

  const run = (fn: () => void) => () => {
    fn();
    setOpen(false);
  };

  return (
    <div className="debug" ref={ref}>
      <button
        className={`icon-btn icon-btn-lg${open ? " is-on" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-label="Modo demo"
        aria-expanded={open}
        title="Modo demo: escenarios y ataques"
      >
        <FlaskConical size={18} strokeWidth={1.8} aria-hidden="true" />
      </button>

      {open && (
        <aside className="debug-panel glass in" aria-label="Modo demo">
          <div className="debug-head">
            <strong>Modo demo</strong>
            <button className="btn-ghost" onClick={() => setOpen(false)}>
              Cerrar
            </button>
          </div>
          <span className="debug-note">Para mostrar Ulysses en vivo. Todo pasa de verdad en preprod.</span>

          <span className="debug-group">Escenarios</span>
          {SCENARIOS.map((s) => (
            <button
              key={s.label}
              className={`debug-item well${s.tone === "warn" ? " tone-warn" : ""}`}
              disabled={!canPay}
              onClick={run(() => onScenario(s.prompt))}
            >
              {s.label}
            </button>
          ))}
          <button className="debug-item well" onClick={run(onReplayOnboarding)}>
            Ver el onboarding desde cero
          </button>

          <span className="debug-group">Ataques con la llave del agente</span>
          {ATTACKS.map((a) => (
            <button
              key={a.kind}
              className="debug-item well tone-bad"
              disabled={!canPay || busy}
              onClick={run(() => onAttack(a.kind))}
            >
              {a.label}
            </button>
          ))}
          {!canPay && <span className="debug-note">Falta la llave del agente en este navegador.</span>}
        </aside>
      )}
    </div>
  );
}
