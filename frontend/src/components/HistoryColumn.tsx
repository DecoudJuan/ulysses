import { useState } from "react";
import type { HistoryEntry } from "../lib/history";
import { clauseLabel } from "../lib/clauses";
import { formatAda, shortAddress } from "../lib/format";
import { ReceiptIcon } from "./ReceiptIcon";

const CARDANOSCAN_PREPROD_TX = "https://preprod.cardanoscan.io/transaction/";

export function HistoryColumn({ entries }: { entries: HistoryEntry[] }) {
  return (
    <section className="column history-column">
      <header className="column-header">
        <h2>Historial</h2>
      </header>
      {entries.length === 0 ? (
        <p className="muted small">Todavía no hubo intentos de pago.</p>
      ) : (
        <ul className="history-list">
          {entries.map((e) => (
            <HistoryRow key={e.id} entry={e} />
          ))}
        </ul>
      )}
    </section>
  );
}

function HistoryRow({ entry }: { entry: HistoryEntry }) {
  const [copied, setCopied] = useState(false);

  return (
    <li className={`history-row history-${entry.kind}`}>
      <div className="row-between">
        <span className="muted small">{shortAddress(entry.to)}</span>
        <span className="muted small">{formatAda(entry.lovelace)}</span>
      </div>
      <div className="row-between">
        <StatusLabel entry={entry} />
        {entry.kind === "accepted" && (
          <span className="history-receipt" title={entry.txHash}>
            <ReceiptIcon />
            <button
              className="btn btn-link btn-small"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(entry.txHash);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                } catch {
                  // Clipboard API can be unavailable; the hash is still
                  // visible in the tooltip and the cardanoscan link.
                }
              }}
            >
              {copied ? "Copiado" : "Copiar"}
            </button>
            <a
              className="btn btn-link btn-small"
              href={`${CARDANOSCAN_PREPROD_TX}${entry.txHash}`}
              target="_blank"
              rel="noreferrer"
            >
              cardanoscan
            </a>
          </span>
        )}
      </div>
    </li>
  );
}

function StatusLabel({ entry }: { entry: HistoryEntry }) {
  if (entry.kind === "accepted") {
    const text =
      entry.confirmation === "confirmed"
        ? "Aceptada"
        : entry.confirmation === "unconfirmed"
          ? "No confirmó"
          : "Enviada";
    return <span className={`status status-${entry.confirmation}`}>{text}</span>;
  }
  if (entry.kind === "rejected") {
    return <span className="status status-rejected">{clauseLabel(entry.clause)}</span>;
  }
  return <span className="status status-rejected">Rechazada por vos</span>;
}
