import { useState } from "react";

// A toggle switch with a small popover confirm (Sí/No) — matches the
// approved design reference, which doesn't gate pausing behind a hold
// gesture, just a lightweight "are you sure" since it's a real tx.
export function FreezeToggle({
  frozen,
  canToggle,
  onToggle,
}: {
  frozen: boolean;
  canToggle: boolean;
  onToggle: () => void;
}) {
  const [confirming, setConfirming] = useState(false);

  return (
    <div className="pause-toggle-wrap">
      <button
        type="button"
        className="pause-toggle"
        disabled={!canToggle}
        title={canToggle ? undefined : "Conectá con Lace como dueño para pausar o reanudar al agente."}
        aria-label="Pausar agente"
        role="switch"
        aria-checked={!frozen}
        onClick={() => setConfirming((c) => !c)}
      >
        <span>{frozen ? "Congelado" : "Activo"}</span>
        <span className="pause-track" style={{ background: frozen ? "rgba(255,194,74,.35)" : "rgba(77,124,255,.65)" }}>
          <span className="pause-knob" style={{ left: frozen ? "3px" : "19px" }} />
        </span>
      </button>

      {confirming && (
        <div className="pause-popover" role="alertdialog" aria-label={frozen ? "¿Descongelar la wallet?" : "¿Congelar la wallet?"}>
          <strong>{frozen ? "¿Descongelar la wallet?" : "¿Congelar la wallet?"}</strong>
          <span className="small muted">
            {frozen
              ? "El agente vuelve a poder pagar, siempre dentro de las reglas."
              : "Se aplica al instante: el agente no puede pagarle a nadie hasta que la descongeles."}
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
