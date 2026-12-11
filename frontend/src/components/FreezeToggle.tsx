import { useState } from "react";

// A toggle switch with a small popover confirm (Sí/No) — matches the
// approved design reference, which doesn't gate pausing behind a hold
// gesture, just a lightweight "are you sure" since it's a real tx.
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

  return (
    <div className="pause-toggle-wrap">
      <button
        type="button"
        className="pause-toggle"
        disabled={!canToggle || pending !== null}
        title={canToggle ? undefined : "Conectá con Lace como dueño para congelar o descongelar la wallet."}
        aria-label="Congelar wallet"
        aria-busy={pending !== null}
        role="switch"
        aria-checked={!frozen}
        onClick={() => setConfirming((c) => !c)}
      >
        <span>{pending === "freeze" ? "Congelando…" : pending === "unfreeze" ? "Descongelando…" : frozen ? "Congelada" : "Activa"}</span>
        <span className="pause-track" style={{ background: frozen ? "rgba(255,194,74,.35)" : "rgba(77,124,255,.65)" }}>
          <span className="pause-knob" style={{ left: frozen ? "3px" : "19px" }} />
        </span>
      </button>

      {confirming && pending === null && (
        <div className="pause-popover" role="alertdialog" aria-label={frozen ? "¿Descongelar la wallet?" : "¿Congelar la wallet?"}>
          <strong>{frozen ? "¿Descongelar la wallet?" : "¿Congelar la wallet?"}</strong>
          <span className="small muted">
            {frozen
              ? "El agente vuelve a poder pagar, siempre dentro de las reglas. Tarda unos segundos: lo confirma la red."
              : "Tarda unos segundos: lo confirma la red. Desde que firmás, el agente no puede pagarle a nadie hasta que la descongeles."}
          </span>
          <div className="row-between">
            <button className="btn btn-small" onClick={() => setConfirming(false)}>
              No
            </button>
            <button
              className="btn btn-small btn-primary"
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
