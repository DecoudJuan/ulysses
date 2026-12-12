import { useEffect, useRef, useState } from "react";
import type { Theme } from "../lib/prefs";
import { setOnboardingSeen } from "../lib/onboarding";

interface Step {
  id: string;
  name: string;
  title: string;
  text: string;
  photo: string;
  shotAlt: string;
}

const STEPS: Step[] = [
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

const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Full-screen walkthrough of the five parts of the app: a photo on the left,
 * the text on top and a capture of that part below. Arrows move, Escape
 * closes, focus stays inside while it is open.
 */
export function Onboarding({ theme, startAt = 0, onClose }: { theme: Theme; startAt?: number; onClose: () => void }) {
  const [step, setStep] = useState(() => Math.min(Math.max(startAt, 0), STEPS.length - 1));
  const [dir, setDir] = useState<"next" | "back">("next");
  const root = useRef<HTMLDivElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);
  const last = step === STEPS.length - 1;
  const s = STEPS[step];

  const close = () => {
    setOnboardingSeen(true);
    onClose();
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
      if (last) close();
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

  const shot = `/onboarding/${s.id}${theme === "oscuro" ? "-oscuro" : ""}.png`;

  return (
    <div
      className="onb"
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
            Saltar
          </button>
        </div>

        <div className={`onb-body onb-${dir}`} key={s.id}>
          <div className="onb-text" aria-live="polite">
            <span className="sr-only">
              Paso {step + 1} de {STEPS.length}.{" "}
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
              Atrás
            </button>
            <button type="button" className="btn btn-primary" ref={nextBtn} onClick={() => (last ? close() : go(step + 1))}>
              {last ? "Empezar" : "Siguiente"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
