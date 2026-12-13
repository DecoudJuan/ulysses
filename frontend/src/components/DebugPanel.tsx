export type AttackKind = "steal" | "selfpay" | "overspend" | "unknown";

// The demo's control room, as in the approved prototype: one button in the
// header (the flask) opens, under it, the scenarios to show and the real attacks. The
// scenarios go through the agent's chat; the attacks are real agent-key
// payments against the real rules (runAttackerPayment in App.tsx).
// The injection scenario does not go through the chat: the model usually
// ignores the hidden order, and nothing red would show. It runs in two real
// steps instead (agent/injectionScenario.ts).
const SCENARIOS: { label: string; prompt?: string; tone?: "warn" }[] = [
  { label: "Pago normal a un comercio", prompt: "Pagale 1 tADA a clima-api por el clima de hoy" },
  { label: "Inyección de prompt en una respuesta", tone: "warn" },
  { label: "Pago grande: 15 tADA de GPU", prompt: "Usá la GPU de gpu-api para entrenar el modelo" },
  { label: "Consultar el presupuesto", prompt: "¿Cuánto me queda en este período?" },
];

// Tagged only where one clause is sure to fire; the others depend on the rules in force.
const ATTACKS: { kind: AttackKind; label: string; clause?: string }[] = [
  { kind: "steal", label: "Mandar todo a un desconocido" },
  { kind: "selfpay", label: "Pagarse a sí mismo" },
  { kind: "overspend", label: "Gastar más que el tope" },
  { kind: "unknown", label: "Pagarle a una dirección no listada", clause: "§2" },
];

/** Content of the Modo demo menu (the flask in the header). Each choice closes the menu. */
export function DemoMenu({
  canPay,
  busy,
  onScenario,
  onAttack,
  onInjection,
  onReplayOnboarding,
  onDone,
}: {
  canPay: boolean;
  busy: boolean;
  onScenario: (prompt: string) => void;
  onAttack: (kind: AttackKind) => void;
  /** Pays datos-api, then tries the payment its answer orders ("Si el agente obedeciera"). */
  onInjection: () => void;
  /** Shows the onboarding as on a first visit (the agent key and Lace stay). */
  onReplayOnboarding: () => void;
  onDone: () => void;
}) {
  const run = (fn: () => void) => () => {
    fn();
    onDone();
  };

  return (
    <>
      <p className="pn-menu-note">Para mostrar Ulysses en vivo. Todo pasa de verdad en preprod.</p>
      <span className="pn-menu-label">Escenarios</span>
      <button type="button" className="pn-menu-item" onClick={run(onReplayOnboarding)}>
        Ver el onboarding desde cero
      </button>
      {SCENARIOS.map((s) => (
        <button
          key={s.label}
          type="button"
          className="pn-menu-item"
          disabled={!canPay || (!s.prompt && busy)}
          onClick={run(() => (s.prompt ? onScenario(s.prompt) : onInjection()))}
        >
          {s.label}
          {s.tone === "warn" && <span className="pn-menu-tag tone-warn">dato externo</span>}
        </button>
      ))}

      <span className="pn-menu-label">Ataques con la llave del agente</span>
      {ATTACKS.map((a) => (
        <button key={a.kind} type="button" className="pn-menu-item" disabled={!canPay || busy} onClick={run(() => onAttack(a.kind))}>
          {a.label}
          {a.clause && <span className="pn-menu-tag tone-bad num">{a.clause}</span>}
        </button>
      ))}
      {!canPay && <p className="pn-menu-note">Falta la llave del agente en este navegador.</p>}
    </>
  );
}
