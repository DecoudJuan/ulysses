import { useState } from "react";

const CONFIRM_WORD = "CERRAR";

export function CloseWalletControl({ onClose }: { onClose: () => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
            setError(null);
            try {
              await onClose();
              setOpen(false);
              setTyped("");
            } catch (err) {
              // Shown here: the page's own notices sit behind the modal.
              setError(err instanceof Error ? err.message : "No se pudo cerrar la wallet.");
            } finally {
              setClosing(false);
            }
          }}
        >
          {closing ? "Cerrando…" : "Confirmar cierre"}
        </button>
      </div>
      {error && <p className="notice notice-error small">{error}</p>}
    </div>
  );
}
