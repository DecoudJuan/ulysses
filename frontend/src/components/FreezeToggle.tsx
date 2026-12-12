import { useEffect, useRef, useState } from "react";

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
  const label = pending === "freeze" ? "Congelando…" : pending === "unfreeze" ? "Descongelando…" : frozen ? "Congelada" : "Activa";

  return (
    <div className="pn-freeze-wrap" ref={wrap} onKeyDown={(e) => e.key === "Escape" && confirming && cancel()}>
      <button
        ref={button}
        type="button"
        className={`pn-freeze${on ? " is-on" : ""}`}
        disabled={!canToggle || pending !== null}
        title={canToggle ? undefined : "Conectá Lace como dueño para congelar o descongelar la wallet."}
        aria-label="Wallet activa"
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
          <strong id="pn-freeze-q">{frozen ? "¿Descongelar la wallet?" : "¿Congelar la wallet?"}</strong>
          <span id="pn-freeze-d" className="pn-menu-note">
            {frozen
              ? "El agente vuelve a poder pagar, siempre dentro de las reglas. Tarda unos segundos: lo confirma la red."
              : "Tarda unos segundos: lo confirma la red. Desde que firmás, el agente no puede pagarle a nadie hasta que la descongeles."}
          </span>
          <div className="pn-pop-actions">
            <button type="button" className="pn-btn" onClick={cancel}>
              No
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
              {frozen ? "Descongelar" : "Congelar ya"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
