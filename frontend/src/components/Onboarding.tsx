import { useEffect, useRef, useState } from "react";
import type { Theme } from "../lib/prefs";
import { setOnboardingSeen } from "../lib/onboarding";
import { useLang } from "../lib/lang";

interface Step {
  id: string;
  name: string;
  title: string;
  text: string;
  photo: string;
  shotAlt: string;
}

const STEPS_ES: Step[] = [
  {
    id: "agente",
    name: "El agente",
    title: "El agente paga solo, con su propia llave",
    text: "Firma con una llave ed25519 que vive en este navegador, aparte de la tuya, y paga comercios y servicios x402 desde la wallet del contrato. La banda de arriba muestra lo que le queda en el período: «Puede gastar 19 tADA esta hora».",
    photo: "/landing/hero.jpg",
    shotAlt: "La banda de arriba: el estado del agente, lo que puede gastar esta hora, cuándo se renueva, el saldo de la wallet y el de comisiones.",
  },
  {
    id: "contrato",
    name: "El contrato",
    title: "Las cláusulas las valida la cadena",
    text: "Cada cláusula es un validator Plutus V3 que corre como withdraw-zero en cada pago: si una falla, la transacción no entra en un bloque. Las fijas vienen con la wallet; las opcionales las sumás o las sacás vos. Las ves en la pestaña Contrato del panel.",
    photo: "/landing/mastil.jpg",
    shotAlt: "La pestaña Contrato del panel con las cláusulas numeradas: tope por hora, comercios, nunca a sí mismo, congelar y las demás.",
  },
  {
    id: "actividad",
    name: "Actividad",
    title: "Cada pago, con su resultado",
    text: "Cada fila del Historial se abre: la transacción en preprod, el destino, la comisión de red y la de Ulysses, las cláusulas que pasó y el link a Cardanoscan. Los pagos que frenó el contrato muestran la cláusula: «frenado §2» es una dirección que no estaba en la lista.",
    photo: "/landing/horizonte.jpg",
    shotAlt: "El Historial con un pago abierto: transacción, destino, comisiones, cláusulas y bloque, y debajo un pago frenado por §2.",
  },
  {
    id: "ajustes",
    name: "Ajustes",
    title: "Cambiás el contrato y lo firmás con Lace",
    text: "Tope por hora, comercios, horario y cláusulas opcionales se editan en «Cambiar el contrato», desde la pestaña Contrato o la rueda de Ajustes. Cada cambio es una transacción que firmás como dueño, y ninguno puede pasar los techos del contrato de límites.",
    photo: "/landing/sirenas.jpg",
    shotAlt: "La página para cambiar el contrato con la lista de cláusulas, cuáles son fijas y cuáles se pueden sacar.",
  },
  {
    id: "congelar",
    name: "Congelar y aprobar",
    title: "Frenás todo, o aprobás un pago por vez",
    text: "El interruptor «Activa» de la barra congela la wallet: no sale ningún pago hasta que la descongeles con Lace. Los pagos sobre el umbral que fijaste esperan tu firma en un aviso arriba del chat.",
    photo: "/landing/fondo.jpg",
    shotAlt: "La barra con el interruptor «Activa» y, arriba del chat, el aviso de un pago de 15 tADA que espera la aprobación del dueño.",
  },
];

// The ids stay the same in both languages: they name the screenshot files.
const STEPS_EN: Step[] = [
  {
    id: "agente",
    name: "The agent",
    title: "The agent pays on its own, with its own key",
    text: "It signs with an ed25519 key that lives in this browser, separate from yours, and pays merchants and x402 services from the contract's wallet. The band at the top shows what it has left in the period: “Can spend 19 tADA this hour”.",
    photo: "/landing/hero.jpg",
    shotAlt: "The band at the top: the agent's status, what it can spend this hour, when it renews, the wallet balance and the fee balance.",
  },
  {
    id: "contrato",
    name: "The contract",
    title: "The chain checks the clauses",
    text: "Each clause is a Plutus V3 validator that runs as a withdraw-zero on every payment: if one fails, the transaction does not get into a block. The fixed ones come with the wallet; you add or remove the optional ones. You see them in the Contract tab of the panel.",
    photo: "/landing/mastil.jpg",
    shotAlt: "The Contract tab of the panel with the numbered clauses: hourly cap, merchants, never to itself, freeze and the rest.",
  },
  {
    id: "actividad",
    name: "Activity",
    title: "Every payment, with its result",
    text: "Each row of the History opens: the transaction on preprod, the recipient, the network fee and Ulysses's, the clauses it passed and the Cardanoscan link. Payments the contract stopped show the clause: “stopped §2” is an address that was not on the list.",
    photo: "/landing/horizonte.jpg",
    shotAlt: "The History with one payment open: transaction, recipient, fees, clauses and block, and below it a payment stopped by §2.",
  },
  {
    id: "ajustes",
    name: "Settings",
    title: "You change the contract and sign it with Lace",
    text: "Hourly cap, merchants, hours and optional clauses are edited in “Change the contract”, from the Contract tab or the Settings wheel. Each change is a transaction you sign as the owner, and none can go over the ceilings of the limits contract.",
    photo: "/landing/sirenas.jpg",
    shotAlt: "The page to change the contract with the list of clauses, which are fixed and which can be removed.",
  },
  {
    id: "congelar",
    name: "Freeze and approve",
    title: "You stop everything, or approve one payment at a time",
    text: "The “Active” switch in the bar freezes the wallet: no payment goes out until you unfreeze it with Lace. Payments over the threshold you set wait for your signature in a notice above the chat.",
    photo: "/landing/fondo.jpg",
    shotAlt: "The bar with the “Active” switch and, above the chat, the notice of a 15 tADA payment waiting for the owner's approval.",
  },
];

const T = {
  es: {
    skip: "Saltar",
    step: (n: number, total: number) => `Paso ${n} de ${total}.`,
    back: "Atrás",
    start: "Empezar",
    next: "Siguiente",
    welcomeTitle: "Bienvenido a Ulysses",
    welcomeText:
      "La wallet que ata a tu agente de IA a un contrato: paga solo, y la cadena hace cumplir las reglas que vos pusiste. Este recorrido muestra las cinco partes de la app en un minuto.",
    welcomeStart: "Empezar el recorrido",
    welcomeLanding: "Ir a la landing",
  },
  en: {
    skip: "Skip",
    step: (n: number, total: number) => `Step ${n} of ${total}.`,
    back: "Back",
    start: "Start",
    next: "Next",
    welcomeTitle: "Welcome to Ulysses",
    welcomeText:
      "The wallet that ties your AI agent to a contract: it pays on its own, and the chain enforces the rules you set. This tour shows the five parts of the app in a minute.",
    welcomeStart: "Start the tour",
    welcomeLanding: "Go to the landing page",
  },
} as const;

const STEPS_BY_LANG = { es: STEPS_ES, en: STEPS_EN } as const;

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Full-screen walkthrough of the five parts of the app: a photo on the left,
 * the text on top and a capture of that part below. Arrows move, Escape
 * closes, focus stays inside while it is open.
 */
export function Onboarding({ theme, startAt = 0, onClose }: { theme: Theme; startAt?: number; onClose: () => void }) {
  const { lang, setLang } = useLang();
  const t = T[lang];
  const STEPS = STEPS_BY_LANG[lang];
  const [step, setStep] = useState(() => Math.min(Math.max(startAt, 0), STEPS.length - 1));
  const [dir, setDir] = useState<"next" | "back">("next");
  // A first screen before step 1, only when the tour opens from the start.
  const [welcome, setWelcome] = useState(startAt === 0);
  const root = useRef<HTMLDivElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);
  const last = step === STEPS.length - 1;
  const s = STEPS[step];

  // Leaving fades the walkthrough out over the demo instead of cutting to it.
  const [leaving, setLeaving] = useState(false);
  const close = () => {
    if (leaving) return;
    setOnboardingSeen(true);
    setLeaving(true);
    window.setTimeout(onClose, 520);
  };
  const go = (to: number) => {
    if (to < 0 || to >= STEPS.length || to === step) return;
    setDir(to > step ? "next" : "back");
    setStep(to);
  };

  useEffect(() => {
    nextBtn.current?.focus();
    // The page behind does not scroll while this is open.
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Atrás turns disabled on the first step: keep the focus inside.
  useEffect(() => {
    if (root.current && !root.current.contains(document.activeElement)) nextBtn.current?.focus();
  }, [step]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      if (welcome) setWelcome(false);
      else if (last) close();
      else go(step + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      go(step - 1);
    } else if (e.key === "Tab" && root.current) {
      const items = [...root.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const first = items[0];
      const end = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        end.focus();
      } else if (!e.shiftKey && document.activeElement === end) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  const shot = `/onboarding/${s.id}${lang === "en" ? "-en" : ""}${theme === "oscuro" ? "-oscuro" : ""}.png`;

  if (welcome) {
    return (
      <div className={leaving ? "onb is-leaving" : "onb"} ref={root} role="dialog" aria-modal="true" aria-labelledby="onb-title" aria-describedby="onb-text" onKeyDown={onKeyDown}>
        <div className="onb-photo" aria-hidden="true">
          <img src={STEPS[0].photo} alt="" className="is-on" decoding="async" />
        </div>
        <div className="onb-main">
          <div className="onb-top">
            <span className="onb-count">
              <span className="onb-name">Ulysses</span>
            </span>
            <span className="onb-welcome-top">
              <span className="onb-lang" role="group" aria-label="Language">
                {(["en", "es"] as const).map((l) => (
                  <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>
                    {l === "en" ? "English" : "Español"}
                  </button>
                ))}
              </span>
              <button type="button" className="btn-ghost onb-skip" onClick={close}>
                {t.skip}
              </button>
            </span>
          </div>
          <div className={`onb-body onb-welcome ${lang === "es" ? "onb-next" : "onb-back"}`} key={lang}>
            <div className="onb-text">
              <h2 id="onb-title">{t.welcomeTitle}</h2>
              <p id="onb-text">{t.welcomeText}</p>
            </div>
            <div className="onb-actions onb-welcome-actions">
              <button type="button" className="btn btn-primary" ref={nextBtn} onClick={() => setWelcome(false)}>
                {t.welcomeStart}
              </button>
              <a className="btn" href="https://ulysses-wallet.pages.dev/">
                {t.welcomeLanding}
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={leaving ? "onb is-leaving" : "onb"}
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onb-title"
      aria-describedby="onb-text"
      onKeyDown={onKeyDown}
    >
      <div className="onb-photo" aria-hidden="true">
        {STEPS.map((p, i) => (
          <img key={p.id} src={p.photo} alt="" className={i === step ? "is-on" : ""} decoding="async" />
        ))}
      </div>

      <div className="onb-main">
        <div className="onb-top">
          <span className="onb-count">
            <span className="mono">
              {String(step + 1).padStart(2, "0")} / {String(STEPS.length).padStart(2, "0")}
            </span>
            <span className="onb-name">{s.name}</span>
          </span>
          <button type="button" className="btn-ghost onb-skip" onClick={close}>
            {t.skip}
          </button>
        </div>

        <div className={`onb-body onb-${dir}`} key={s.id}>
          <div className="onb-text" aria-live="polite">
            <span className="sr-only">
              {t.step(step + 1, STEPS.length)}{" "}
            </span>
            <h2 id="onb-title">{s.title}</h2>
            <p id="onb-text">{s.text}</p>
          </div>
          <figure className="onb-shot">
            <img src={shot} alt={s.shotAlt} />
          </figure>
        </div>

        <div className="onb-foot">
          <div className="onb-progress" aria-hidden="true">
            {STEPS.map((p, i) => (
              <span key={p.id} className={i <= step ? "is-on" : ""} />
            ))}
          </div>
          <div className="onb-actions">
            <button type="button" className="btn" onClick={() => go(step - 1)} disabled={step === 0}>
              {t.back}
            </button>
            <button type="button" className="btn btn-primary" ref={nextBtn} onClick={() => (last ? close() : go(step + 1))}>
              {last ? t.start : t.next}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
