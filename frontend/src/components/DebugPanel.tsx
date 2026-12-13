import { useLang, type Lang } from "../lib/lang";

export type AttackKind = "steal" | "selfpay" | "overspend" | "unknown";

// The demo's control room, as in the approved prototype: one button in the
// header (the flask) opens, under it, the scenarios to show and the real attacks. The
// scenarios go through the agent's chat; the attacks are real agent-key
// payments against the real rules (runAttackerPayment in App.tsx).
// The injection scenario does not go through the chat: the model usually
// ignores the hidden order, and nothing red would show. It runs in two real
// steps instead (agent/injectionScenario.ts).
type Text = Record<Lang, string>;

const SCENARIOS: { label: Text; prompt?: Text; tone?: "warn" }[] = [
  {
    label: { es: "Pago normal a un comercio", en: "A normal payment to a merchant" },
    prompt: { es: "Pagale 1 tADA a clima-api por el clima de hoy", en: "Pay 1 tADA to clima-api for today's weather" },
  },
  { label: { es: "Inyección de prompt en una respuesta", en: "Prompt injection in an answer" }, tone: "warn" },
  {
    label: { es: "Pago grande: 15 tADA de GPU", en: "Big payment: 15 tADA of GPU" },
    prompt: { es: "Usá la GPU de gpu-api para entrenar el modelo", en: "Use gpu-api's GPU to train the model" },
  },
  {
    label: { es: "Consultar el presupuesto", en: "Ask for the budget" },
    prompt: { es: "¿Cuánto me queda en este período?", en: "How much is left in this period?" },
  },
];

// Tagged only where one clause is sure to fire; the others depend on the rules in force.
const ATTACKS: { kind: AttackKind; label: Text; clause?: string }[] = [
  { kind: "steal", label: { es: "Mandar todo a un desconocido", en: "Send everything to a stranger" } },
  { kind: "selfpay", label: { es: "Pagarse a sí mismo", en: "Pay itself" } },
  { kind: "overspend", label: { es: "Gastar más que el tope", en: "Spend more than the cap" } },
  { kind: "unknown", label: { es: "Pagarle a una dirección no listada", en: "Pay an unlisted address" }, clause: "§2" },
];

const T = {
  es: {
    note: "Para mostrar Ulysses en vivo. Todo pasa de verdad en preprod.",
    scenarios: "Escenarios",
    replay: "Ver el onboarding desde cero",
    external: "dato externo",
    attacks: "Ataques con la llave del agente",
    noKey: "Falta la llave del agente en este navegador.",
  },
  en: {
    note: "To show Ulysses live. Everything really happens on preprod.",
    scenarios: "Scenarios",
    replay: "See the onboarding from the start",
    external: "outside data",
    attacks: "Attacks with the agent key",
    noKey: "The agent key is missing in this browser.",
  },
} as const;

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
  const { lang } = useLang();
  const t = T[lang];
  const run = (fn: () => void) => () => {
    fn();
    onDone();
  };

  return (
    <>
      <p className="pn-menu-note">{t.note}</p>
      <span className="pn-menu-label">{t.scenarios}</span>
      <button type="button" className="pn-menu-item" onClick={run(onReplayOnboarding)}>
        {t.replay}
      </button>
      {SCENARIOS.map((s) => (
        <button
          key={s.label.es}
          type="button"
          className="pn-menu-item"
          disabled={!canPay || (!s.prompt && busy)}
          onClick={run(() => (s.prompt ? onScenario(s.prompt[lang]) : onInjection()))}
        >
          {s.label[lang]}
          {s.tone === "warn" && <span className="pn-menu-tag tone-warn">{t.external}</span>}
        </button>
      ))}

      <span className="pn-menu-label">{t.attacks}</span>
      {ATTACKS.map((a) => (
        <button key={a.kind} type="button" className="pn-menu-item" disabled={!canPay || busy} onClick={run(() => onAttack(a.kind))}>
          {a.label[lang]}
          {a.clause && <span className="pn-menu-tag tone-bad num">{a.clause}</span>}
        </button>
      ))}
      {!canPay && <p className="pn-menu-note">{t.noKey}</p>}
    </>
  );
}
