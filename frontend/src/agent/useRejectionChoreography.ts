import { useCallback, useEffect, useRef, useState } from "react";
import type { UlyssesFailure } from "ulysses-off-chain";

// The "momento wow" (diseno-ui.md §3): a line draws from the operations row
// that just got rejected to the clause that stopped it, the clause lights up
// red and shakes once, the row gets its stamp, and the split-flap counter
// jams to show the budget never moved. Replaces a flat activeClause/timeout
// with a real phase sequence; ContractColumn/HistoryColumn/AllowanceCard each
// just read the piece of state they need off this hook.
export type ChoreographyPhase = "idle" | "linking" | "clauseLit" | "stamped" | "done";

export interface RejectionLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ClauseTriggerDetail {
  to: string;
  lovelace: bigint;
  message: string;
  historyId: string;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function useRejectionChoreography() {
  const [phase, setPhase] = useState<ChoreographyPhase>("idle");
  const [activeClause, setActiveClause] = useState<UlyssesFailure | null>(null);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const [line, setLine] = useState<RejectionLine | null>(null);
  const timers = useRef<number[]>([]);

  const clearTimers = () => {
    for (const t of timers.current) window.clearTimeout(t);
    timers.current = [];
  };

  const trigger = useCallback((clause: UlyssesFailure, detail: ClauseTriggerDetail) => {
    clearTimers();
    setActiveClause(clause);
    setActiveHistoryId(detail.historyId);

    if (prefersReducedMotion()) {
      setPhase("stamped");
      timers.current.push(window.setTimeout(() => setPhase("done"), 50));
      return;
    }
    setPhase("linking");
  }, []);

  // "linking": measure the row and the clause once both exist in the DOM
  // (they do by the time this effect runs — reject()/runPayment's catch
  // append the history entry and bump historyVersion before calling this).
  useEffect(() => {
    if (phase !== "linking" || !activeHistoryId || !activeClause) return;
    const rowEl = document.querySelector(`[data-history-row="${activeHistoryId}"]`);
    const clauseEl = document.querySelector(`[data-clause="${activeClause}"]`);
    if (rowEl && clauseEl) {
      const r1 = rowEl.getBoundingClientRect();
      const r2 = clauseEl.getBoundingClientRect();
      setLine({ x1: r1.right, y1: r1.top + r1.height / 2, x2: r2.left, y2: r2.top + r2.height / 2 });
    }
    timers.current.push(window.setTimeout(() => setPhase("clauseLit"), 250));
    return clearTimers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, activeHistoryId, activeClause]);

  useEffect(() => {
    if (phase !== "clauseLit") return;
    timers.current.push(window.setTimeout(() => setPhase("stamped"), 300));
    return clearTimers;
  }, [phase]);

  useEffect(() => {
    if (phase !== "stamped") return;
    timers.current.push(
      window.setTimeout(() => {
        setPhase("done");
        setLine(null);
        setActiveClause(null);
        setActiveHistoryId(null);
      }, 400),
    );
    return clearTimers;
  }, [phase]);

  useEffect(() => clearTimers, []);

  return {
    phase,
    activeClause,
    line,
    shake: phase === "clauseLit",
    jam: phase === "clauseLit" || phase === "stamped",
    trigger,
  };
}
