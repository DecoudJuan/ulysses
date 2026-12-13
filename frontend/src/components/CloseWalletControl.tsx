import { useState } from "react";
import { useLang } from "../lib/lang";

const T = {
  es: {
    confirmWord: "CERRAR",
    open: "Cerrar wallet",
    warnA: "Esto manda todo el saldo a la dirección de recuperación y no se puede deshacer. Escribí",
    warnB: "para confirmar.",
    cancel: "Cancelar",
    closing: "Cerrando…",
    confirm: "Confirmar cierre",
    failed: "No se pudo cerrar la wallet.",
  },
  en: {
    confirmWord: "CLOSE",
    open: "Close wallet",
    warnA: "This sends the whole balance to the recovery address and cannot be undone. Type",
    warnB: "to confirm.",
    cancel: "Cancel",
    closing: "Closing…",
    confirm: "Confirm close",
    failed: "Could not close the wallet.",
  },
} as const;

export function CloseWalletControl({ onClose }: { onClose: () => void | Promise<void> }) {
  const t = T[useLang().lang];
  const CONFIRM_WORD = t.confirmWord;
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button className="btn btn-small btn-warn" onClick={() => setOpen(true)}>
        {t.open}
      </button>
    );
  }

  return (
    <div className="card close-wallet-confirm">
      <p className="small">
        {t.warnA} <strong>{CONFIRM_WORD}</strong> {t.warnB}
      </p>
      <input
        type="text"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder={CONFIRM_WORD}
      />
      <div className="row-between">
        <button className="btn btn-small" onClick={() => { setOpen(false); setTyped(""); }} disabled={closing}>
          {t.cancel}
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
              setError(err instanceof Error ? err.message : t.failed);
            } finally {
              setClosing(false);
            }
          }}
        >
          {closing ? t.closing : t.confirm}
        </button>
      </div>
      {error && <p className="notice notice-error small">{error}</p>}
    </div>
  );
}
