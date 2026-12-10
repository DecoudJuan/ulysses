import { useState } from "react";

const CONFIRM_WORD = "CERRAR";

export function CloseWalletControl({ onClose }: { onClose: () => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [closing, setClosing] = useState(false);

  if (!open) {
    return (
      <button className="btn btn-small btn-warn" onClick={() => setOpen(true)}>
        Cerrar wallet
      </button>
    );
  }

  return (
    <div className="card close-wallet-confirm">
      <p className="small">
        Esto manda todo el saldo a la dirección de recuperación y no se puede deshacer. Escribí{" "}
        <strong>{CONFIRM_WORD}</strong> para confirmar.
      </p>
      <input
        type="text"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder={CONFIRM_WORD}
      />
      <div className="row-between">
        <button className="btn btn-small" onClick={() => { setOpen(false); setTyped(""); }} disabled={closing}>
          Cancelar
        </button>
        <button
          className="btn btn-small btn-warn"
          disabled={typed !== CONFIRM_WORD || closing}
          onClick={async () => {
            setClosing(true);
            try {
              await onClose();
            } finally {
              setClosing(false);
              setOpen(false);
              setTyped("");
            }
          }}
        >
          {closing ? "Cerrando…" : "Confirmar cierre"}
        </button>
      </div>
    </div>
  );
}
