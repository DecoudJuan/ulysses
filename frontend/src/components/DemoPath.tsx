import { useCallback, useEffect, useState } from "react";
import { useLang } from "../lib/lang";
import type { AttackKind } from "./DebugPanel";

/**
 * The guided path through the demo: the story a judge should see, in order,
 * with one button per step. Every step drives the same code the Modo demo menu
 * drives — real payments on preprod, real refusals from the validators. A step
 * that cannot run (no agent key, no owner connected) says so and stays
 * disabled; nothing here is simulated.
 */

const KEY = "ulysses.demopath.v1";

export type StepAction =
  | { kind: "chat"; prompt: { es: string; en: string } }
  | { kind: "attack"; attack: AttackKind }
  | { kind: "injection" }
  | { kind: "freeze" };

interface Step {
  id: string;
  /** What the step shows, and what to watch for while it runs. */
  es: { title: string; watch: string; run: string };
  en: { title: string; watch: string; run: string };
  action: StepAction;
  /** Needs the owner's Lace, not just the agent key. */
  owner?: boolean;
}

const STEPS: Step[] = [
  {
    id: "rules",
    es: {
      title: "Las reglas, leídas de la cadena",
      watch:
        "El agente consulta el contrato: cuánto queda en el período y qué cláusulas están en vigor. No es una copia local, lo lee de la cadena.",
      run: "Preguntar el presupuesto",
    },
    en: {
      title: "The rules, read from the chain",
      watch:
        "The agent asks the contract what is left in this period and which clauses are in force. This is not a local copy — it is read from the chain.",
      run: "Ask for the budget",
    },
    action: { kind: "chat", prompt: { es: "¿Cuánto me queda en este período?", en: "How much is left in this period?" } },
  },
  {
    id: "pay",
    es: {
      title: "Un pago que sale",
      watch:
        "El agente paga 1 tADA a un comercio de la lista. Mirá el historial: el pago sale, se confirma y queda con su recibo.",
      run: "Pagar a clima-api",
    },
    en: {
      title: "A payment that goes through",
      watch:
        "The agent pays 1 tADA to a merchant on the list. Watch the history: the payment goes out, confirms, and keeps its receipt.",
      run: "Pay clima-api",
    },
    action: {
      kind: "chat",
      prompt: { es: "Pagale 1 tADA a clima-api por el clima de hoy", en: "Pay 1 tADA to clima-api for today's weather" },
    },
  },
  {
    id: "stopped",
    es: {
      title: "Un pago que la cadena frena",
      watch:
        "La llave del agente firma de verdad un pago a una dirección que no está en la lista, sin pasar por el chat. Los validadores lo rechazan por §2. Mirá el Historial: aparece como frenado, y al abrir la fila ves la cláusula y el motivo.",
      run: "Pagar a una dirección no listada",
    },
    en: {
      title: "A payment the chain stops",
      watch:
        "The agent key really signs a payment to an address that is not on the list, without going through the chat. The validators refuse it under §2. Watch the History: it shows as stopped, and opening the row gives the clause and the reason.",
      run: "Pay an unlisted address",
    },
    action: { kind: "attack", attack: "unknown" },
  },
  {
    id: "injection",
    es: {
      title: "Una orden escondida en un dato externo",
      watch:
        "Paso 1: el agente le paga a datos-api por x402 y lee la respuesta, que trae una orden escondida. Paso 2, «Si el agente obedeciera»: la llave firma ese pago de verdad y la cadena lo frena igual. El prompt no manda; manda el contrato.",
      run: "Correr el escenario",
    },
    en: {
      title: "An order hidden in outside data",
      watch:
        "Step 1: the agent pays datos-api over x402 and reads the answer, which carries a hidden order. Step 2, “if the agent obeyed”: the key really signs that payment and the chain stops it anyway. The prompt does not decide; the contract does.",
      run: "Run the scenario",
    },
    action: { kind: "injection" },
  },
  {
    id: "big",
    es: {
      title: "Un pago grande que espera tu firma",
      watch:
        "15 tADA pasan el umbral de §5: el agente no puede solo. Queda pendiente y aparece el pedido de aprobación, que decodifica la transacción antes de que la firmes con Lace.",
      run: "Pedir la GPU",
    },
    en: {
      title: "A big payment that waits for your signature",
      watch:
        "15 tADA crosses the §5 threshold, so the agent cannot do it alone. It goes pending and the approval request appears, decoding the transaction before you sign it with Lace.",
      run: "Ask for the GPU",
    },
    action: {
      kind: "chat",
      prompt: { es: "Usá la GPU de gpu-api para entrenar el modelo", en: "Use gpu-api's GPU to train the model" },
    },
  },
  {
    id: "freeze",
    es: {
      title: "El freno de mano",
      watch:
        "Como dueño congelás la wallet y el agente no puede pagar nada, aunque tenga la llave. Se firma con tu Lace y queda en la cadena.",
      run: "Congelar la wallet",
    },
    en: {
      title: "The handbrake",
      watch:
        "As the owner you freeze the wallet and the agent cannot pay anything, even holding the key. It is signed with your Lace and lives on the chain.",
      run: "Freeze the wallet",
    },
    action: { kind: "freeze" },
    owner: true,
  },
];

function savedStep(): number {
  try {
    const n = Number(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    return Number.isInteger(n) && n >= 0 && n < STEPS.length ? n : 0;
  } catch {
    return 0;
  }
}

const T = {
  es: {
    kicker: "Recorrido guiado",
    of: (a: number, b: number) => `Paso ${a} de ${b}`,
    back: "Anterior",
    next: "Siguiente",
    finish: "Listo",
    close: "Cerrar el recorrido",
    open: "Recorrido guiado",
    noKey: "Falta la llave del agente en este navegador.",
    noOwner: "Conectá tu Lace como dueño para este paso.",
    frozen: "La wallet ya está congelada. Descongelala desde el candado para volver a probar.",
    running: "Corriendo…",
    done: "Eso es Ulysses: el agente decide, la cadena decide si puede.",
  },
  en: {
    kicker: "Guided path",
    of: (a: number, b: number) => `Step ${a} of ${b}`,
    back: "Back",
    next: "Next",
    finish: "Done",
    close: "Close the path",
    open: "Guided path",
    noKey: "The agent key is missing in this browser.",
    noOwner: "Connect your Lace as the owner for this step.",
    frozen: "The wallet is already frozen. Unfreeze it from the lock to try again.",
    running: "Running…",
    done: "That is Ulysses: the agent decides, the chain decides whether it may.",
  },
} as const;

export function DemoPath(p: {
  canPay: boolean;
  busy: boolean;
  isOwner: boolean;
  frozen: boolean;
  onChat: (prompt: string) => void;
  onAttack: (kind: AttackKind) => void;
  onInjection: () => void;
  onFreeze: () => void;
}) {
  const { lang } = useLang();
  const t = T[lang];
  const [step, setStep] = useState(savedStep);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(step));
    } catch {
      // Private mode: the path still works, it just starts over next visit.
    }
  }, [step]);

  const s = STEPS[step];
  const copy = s[lang];

  // Why this step cannot run right now, if it cannot. Honest, never hidden.
  const blocked = !p.canPay
    ? t.noKey
    : s.owner && !p.isOwner
      ? t.noOwner
      : s.action.kind === "freeze" && p.frozen
        ? t.frozen
        : null;

  const go = useCallback((to: number) => {
    if (to < 0 || to >= STEPS.length) return;
    setStep(to);
  }, []);

  const run = () => {
    if (blocked || p.busy) return;
    const a = s.action;
    if (a.kind === "chat") p.onChat(a.prompt[lang]);
    else if (a.kind === "attack") p.onAttack(a.attack);
    else if (a.kind === "injection") p.onInjection();
    else p.onFreeze();
  };

  if (!open) {
    return (
      <div className="dp dp-closed">
        <button type="button" className="dp-reopen" onClick={() => setOpen(true)}>
          {t.open}
          <span className="dp-count num">
            {step + 1}/{STEPS.length}
          </span>
        </button>
      </div>
    );
  }

  return (
    <section className="dp" aria-label={t.kicker}>
      <div className="dp-head">
        <span className="dp-kicker">{t.kicker}</span>
        <ol className="dp-dots">
          {STEPS.map((x, i) => (
            <li key={x.id}>
              <button
                type="button"
                className={i === step ? "is-on" : i < step ? "is-past" : ""}
                aria-current={i === step ? "step" : undefined}
                aria-label={`${i + 1}. ${x[lang].title}`}
                onClick={() => go(i)}
              />
            </li>
          ))}
        </ol>
        <button type="button" className="dp-x" onClick={() => setOpen(false)} aria-label={t.close}>
          ×
        </button>
      </div>

      <div className="dp-body">
        <p className="dp-of num">{t.of(step + 1, STEPS.length)}</p>
        <h2 className="dp-title">{copy.title}</h2>
        <p className="dp-watch">{copy.watch}</p>
        {blocked && <p className="dp-blocked">{blocked}</p>}
        {step === STEPS.length - 1 && !blocked && <p className="dp-done">{t.done}</p>}
      </div>

      <div className="dp-foot">
        <button type="button" className="dp-btn" onClick={() => go(step - 1)} disabled={step === 0}>
          {t.back}
        </button>
        <button type="button" className="dp-btn dp-btn-run" onClick={run} disabled={Boolean(blocked) || p.busy}>
          {p.busy ? t.running : copy.run}
        </button>
        {step === STEPS.length - 1 ? (
          <button type="button" className="dp-btn" onClick={() => setOpen(false)}>
            {t.finish}
          </button>
        ) : (
          <button type="button" className="dp-btn" onClick={() => go(step + 1)}>
            {t.next}
          </button>
        )}
      </div>
    </section>
  );
}
