import { useEffect, useRef, useState } from "react";
import type { HistoryEntry } from "../lib/history";
import { clauseLabel } from "../lib/clauses";
import { formatAda, shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";
import { useScrollFade } from "../lib/useScrollFade";
import { ReceiptIcon } from "./ReceiptIcon";
import { SuggestionChip } from "./SuggestionChip";

const CARDANOSCAN_PREPROD_TX = "https://preprod.cardanoscan.io/transaction/";

type Filter = "all" | "accepted" | "rejected";

const EXAMPLE_PROMPTS = ["Pagale 1 tADA a clima-api", "Pagale 80 tADA a una dirección cualquiera"];

export function HistoryColumn({
  entries,
  loading,
  onSuggest,
}: {
  entries: HistoryEntry[];
  loading?: boolean;
  onSuggest?: (text: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const scrollFade = useScrollFade<HTMLDivElement>();
  const seenIds = useRef<Set<string>>(new Set());
  const newIds = entries.filter((e) => !seenIds.current.has(e.id)).map((e) => e.id);

  // Reading the ref during render (above) is fine; only the mutation that
  // marks ids as "seen" is deferred to an effect, after render commits.
  useEffect(() => {
    for (const id of newIds) seenIds.current.add(id);
  });

  const filtered = entries.filter((e) => {
    if (filter === "accepted") return e.kind === "accepted";
    if (filter === "rejected") return e.kind !== "accepted";
    return true;
  });

  return (
    <section className="panel glass operations-column" data-column="operaciones">
      <header className="panel-head">
        <h2>Operaciones de hoy</h2>
        <span className="muted small">
          {entries.filter((e) => e.kind === "accepted").length} aceptadas ·{" "}
          {entries.filter((e) => e.kind !== "accepted").length} frenadas
        </span>
      </header>

      <div className="operations-tabs" role="tablist" aria-label="Filtrar operaciones">
        {([
          ["all", "Todas"],
          ["accepted", "Aceptadas"],
          ["rejected", "Rechazadas"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={filter === value}
            className={`btn btn-small btn-tab ${filter === value ? "btn-tab-active" : ""}`}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <>
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </>
      ) : filtered.length === 0 ? (
        <div className="operations-empty">
          <p className="muted small">Todavía no hubo operaciones. Pedile algo al agente.</p>
          {onSuggest && (
            <div className="suggestion-chips">
              {EXAMPLE_PROMPTS.map((p) => (
                <SuggestionChip key={p} text={p} onPick={onSuggest} />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="operations-scroll" ref={scrollFade}>
        <table className="operations-table">
          <tbody>
            {filtered.map((e) => (
              <HistoryRow key={e.id} entry={e} isNew={newIds.includes(e.id)} />
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}

function HistoryRow({ entry, isNew }: { entry: HistoryEntry; isNew: boolean }) {
  const [copied, setCopied] = useState(false);

  return (
    <tr className={`operations-row ${isNew ? "row-enter" : ""}`} data-history-row={entry.id}>
      <td className="operations-time num">
        {new Date(entry.at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}
      </td>
      <td>
        <StatusLabel entry={entry} />
      </td>
      <td className="operations-to">
        {getMerchantMeta(entry.to)?.name ?? <span className="mono">{shortAddress(entry.to)}</span>}
      </td>
      <td className="operations-amount">{formatAda(entry.lovelace)}</td>
      <td className="small operations-detail">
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
            <a className="btn btn-link btn-small" href={`${CARDANOSCAN_PREPROD_TX}${entry.txHash}`} target="_blank" rel="noreferrer">
              cardanoscan
            </a>
          </span>
        )}
        {entry.kind === "rejected" && <span className="muted">{entry.message}</span>}
      </td>
    </tr>
  );
}

function StatusLabel({ entry }: { entry: HistoryEntry }) {
  if (entry.kind === "accepted") {
    const text =
      entry.confirmation === "confirmed" ? "aceptada" : entry.confirmation === "unconfirmed" ? "sin confirmar" : "enviada";
    return <span className={`operations-status status-${entry.confirmation}`}>{text}</span>;
  }
  if (entry.kind === "rejected") {
    // Local-precheck rejections never reach buildPay, so there is no tx
    // hash to link — "rechazada por el validador del contrato" is the
    // honest framing here, not a fabricated on-chain artifact.
    return <span className="operations-status status-rejected">{clauseLabel(entry.clause)}</span>;
  }
  return <span className="operations-status status-rejected">rechazada por vos</span>;
}
