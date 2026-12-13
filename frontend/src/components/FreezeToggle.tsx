import { useEffect, useRef, useState } from "react";
import { useLang } from "../lib/lang";

const T = {
  es: {
    freezing: "Congelando…",
    unfreezing: "Descongelando…",
    frozen: "Congelada",
    active: "Activa",
    needOwner: "Conectá Lace como dueño para congelar o descongelar la wallet.",
    aria: "Wallet activa",
    qUnfreeze: "¿Descongelar la wallet?",
    qFreeze: "¿Congelar la wallet?",
    dUnfreeze: "El agente vuelve a poder pagar, siempre dentro de las reglas. Tarda unos segundos: lo confirma la red.",
    dFreeze: "Tarda unos segundos: lo confirma la red. Desde que firmás, el agente no puede pagarle a nadie hasta que la descongeles.",
    no: "No",
    unfreeze: "Descongelar",
    freezeNow: "Congelar ya",
  },
  en: {
    freezing: "Freezing…",
    unfreezing: "Unfreezing…",
    frozen: "Frozen",
    active: "Active",
    needOwner: "Connect Lace as the owner to freeze or unfreeze the wallet.",
    aria: "Wallet active",
    qUnfreeze: "Unfreeze the wallet?",
    qFreeze: "Freeze the wallet?",
    dUnfreeze: "The agent can pay again, always within the rules. It takes a few seconds: the network confirms it.",
    dFreeze: "It takes a few seconds: the network confirms it. From the moment you sign, the agent cannot pay anyone until you unfreeze it.",
    no: "No",
    unfreeze: "Unfreeze",
    freezeNow: "Freeze now",
  },
} as const;

// A compact pill switch ("Activa" / "Congelada") with a small confirm under
// it: it is a real transaction, so one "are you sure" and no hold gesture.
export function FreezeToggle({
  frozen,
  canToggle,
  onToggle,
  pending = null,
}: {
  frozen: boolean;
  canToggle: boolean;
  onToggle: () => void;
  /** A freeze or unfreeze signed and waiting for the network. */
  pending?: "freeze" | "unfreeze" | null;
}) {
  const t = T[useLang().lang];
  const [confirming, setConfirming] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const confirmBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!confirming) return;
    const raf = requestAnimationFrame(() => confirmBtn.current?.focus());
    const onDown = (e: MouseEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setConfirming(false);
    document.addEventListener("mousedown", onDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("mousedown", onDown);
    };
  }, [confirming]);

  const cancel = () => {
    setConfirming(false);
    button.current?.focus();
  };
  // The knob shows where the switch is going while the network confirms.
  const on = pending ? pending === "unfreeze" : !frozen;
  const label = pending === "freeze" ? t.freezing : pending === "unfreeze" ? t.unfreezing : frozen ? t.frozen : t.active;

  return (
    <div className="pn-freeze-wrap" ref={wrap} onKeyDown={(e) => e.key === "Escape" && confirming && cancel()}>
      <button
        ref={button}
        type="button"
        className={`pn-freeze${on ? " is-on" : ""}`}
        disabled={!canToggle || pending !== null}
        title={canToggle ? undefined : t.needOwner}
        aria-label={t.aria}
        aria-busy={pending !== null}
        role="switch"
        aria-checked={!frozen}
        aria-expanded={confirming}
        onClick={() => setConfirming((c) => !c)}
      >
        <span className="pn-freeze-text">{label}</span>
        <span className="pn-freeze-track" aria-hidden="true">
          <span className="pn-freeze-knob" />
        </span>
      </button>

      {confirming && pending === null && (
        <div className="pn-pop pn-freeze-pop" role="alertdialog" aria-labelledby="pn-freeze-q" aria-describedby="pn-freeze-d">
          <strong id="pn-freeze-q">{frozen ? t.qUnfreeze : t.qFreeze}</strong>
          <span id="pn-freeze-d" className="pn-menu-note">
            {frozen
              ? t.dUnfreeze
              : t.dFreeze}
          </span>
          <div className="pn-pop-actions">
            <button type="button" className="pn-btn" onClick={cancel}>
              {t.no}
            </button>
            <button
              ref={confirmBtn}
              type="button"
              className="pn-btn pn-btn-solid"
              onClick={() => {
                setConfirming(false);
                onToggle();
              }}
            >
              {frozen ? t.unfreeze : t.freezeNow}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
