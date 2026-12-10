import type { UlyssesFailure } from "ulysses-off-chain";

export type HistoryEntry =
  | {
      id: string;
      at: number;
      kind: "accepted";
      to: string;
      lovelace: bigint;
      txHash: string;
      confirmation: "sent" | "confirmed" | "unconfirmed";
    }
  | {
      id: string;
      at: number;
      kind: "rejected";
      to: string;
      lovelace: bigint;
      clause: UlyssesFailure;
      message: string;
    }
  | {
      id: string;
      at: number;
      kind: "rejected-by-owner";
      to: string;
      lovelace: bigint;
    };

const STORAGE_KEY = "ulysses.history.v1";

// bigint doesn't survive JSON round-trips on its own.
function serialize(entries: HistoryEntry[]): string {
  return JSON.stringify(entries, (_key, value) =>
    typeof value === "bigint" ? { __bigint__: value.toString() } : value,
  );
}

function deserialize(json: string): HistoryEntry[] {
  return JSON.parse(json, (_key, value) =>
    value && typeof value === "object" && "__bigint__" in value
      ? BigInt(value.__bigint__)
      : value,
  );
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? deserialize(raw) : [];
  } catch {
    return [];
  }
}

export function saveHistory(entries: HistoryEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, serialize(entries));
  } catch {
    // localStorage can be unavailable (private mode, quota); history then
    // only lives for the current session, which degrades gracefully.
  }
}

export function appendHistory(entry: HistoryEntry): HistoryEntry[] {
  const next = [entry, ...loadHistory()];
  saveHistory(next);
  return next;
}

export function updateHistory(
  id: string,
  patch: Partial<HistoryEntry>,
): HistoryEntry[] {
  const next = loadHistory().map((e) =>
    e.id === id ? ({ ...e, ...patch } as HistoryEntry) : e,
  );
  saveHistory(next);
  return next;
}
