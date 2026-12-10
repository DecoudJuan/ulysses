import { useState } from "react";

export function FreezeToggle({
  frozen,
  canToggle,
  onToggle,
}: {
  frozen: boolean;
  canToggle: boolean;
  onToggle: () => void;
}) {
  const [pending, setPending] = useState(false);

  if (pending) {
    return (
      <span className="freeze-toggle">
        <span className="muted small">
          {frozen ? "¿Descongelar la wallet?" : "¿Congelar la wallet?"}
        </span>
        <button
          className="btn btn-small"
          onClick={() => {
            setPending(false);
            onToggle();
          }}
        >
          Confirmar
        </button>
        <button className="btn btn-small btn-link" onClick={() => setPending(false)}>
          Cancelar
        </button>
      </span>
    );
  }

  return (
    <button
      className={`btn btn-small ${frozen ? "btn-warn" : ""}`}
      disabled={!canToggle}
      title={canToggle ? undefined : "Conectá con Lace como dueño para congelar o descongelar."}
      onClick={() => setPending(true)}
    >
      {frozen ? "Descongelar" : "Congelar"}
    </button>
  );
}
