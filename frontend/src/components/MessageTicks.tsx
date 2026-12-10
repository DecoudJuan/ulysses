import type { HistoryEntry } from "../lib/history";

// firmada → enviada → confirmada, read straight off the same history entry
// HistoryColumn shows (lib/history.ts's confirmation field), not a separate
// tracker — trackConfirmation() already upgrades it async after submit.
export function MessageTicks({ txHash, history }: { txHash: string; history: HistoryEntry[] }) {
  const entry = history.find((e) => e.kind === "accepted" && e.txHash === txHash);
  if (!entry || entry.kind !== "accepted") return null;

  const sent = true; // reaching here means the tool already signed+submitted
  const confirmed = entry.confirmation === "confirmed";
  const unconfirmed = entry.confirmation === "unconfirmed";

  return (
    <span className="message-ticks">
      <span className="tick-active">firmada ✓</span>
      <span className={sent ? "tick-active" : ""}>enviada {sent ? "✓" : ""}</span>
      <span className={confirmed ? "tick-active" : ""}>
        {unconfirmed ? "sin confirmar" : `confirmada ${confirmed ? "✓" : "…"}`}
      </span>
    </span>
  );
}
