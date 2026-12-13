import type { UlyssesFailure } from "ulysses-off-chain";

/** Which wallet an entry belongs to (its script address). Older entries have none: they are the demo's. */
type Scoped = { wallet?: string };

export type HistoryEntry = Scoped & (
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
    }
);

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

// The history is per wallet: the owner's own wallets (/w/<address>) and the
// demo share this browser's storage, and each shows (and tells its agent)
// only its own payments. App sets the wallet on screen; null shows them all.
let scope: string | null = null;
let legacyWallet: string | null = null;

/** The wallet whose history is read and written, and the demo's (entries without a wallet are its). */
export function setHistoryScope(wallet: string | null, demoWallet: string | null): void {
  scope = wallet;
  legacyWallet = demoWallet;
}

const KINDS = new Set(["accepted", "rejected", "rejected-by-owner"]);

/** An entry as the app writes it: anything else (a hand-edited or old value) is skipped, not crashed on. */
function isEntry(e: unknown): e is HistoryEntry {
  if (!e || typeof e !== "object") return false;
  const x = e as Record<string, unknown>;
  return (
    typeof x.id === "string" &&
    typeof x.at === "number" &&
    Number.isFinite(x.at) &&
    typeof x.kind === "string" &&
    KINDS.has(x.kind) &&
    typeof x.to === "string" &&
    typeof x.lovelace === "bigint" &&
    (x.kind !== "accepted" || typeof x.txHash === "string")
  );
}

function loadAll(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? deserialize(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
  } catch {
    return [];
  }
}

export function loadHistory(): HistoryEntry[] {
  const all = loadAll();
  return scope === null ? all : all.filter((e) => (e.wallet ?? legacyWallet) === scope);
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
  const stamped = entry.wallet || scope === null ? entry : { ...entry, wallet: scope };
  saveHistory([stamped, ...loadAll()]);
  return loadHistory();
}

export function updateHistory(
  id: string,
  patch: Partial<HistoryEntry>,
): HistoryEntry[] {
  const next = loadAll().map((e) =>
    e.id === id ? ({ ...e, ...patch } as HistoryEntry) : e,
  );
  saveHistory(next);
  return loadHistory();
}
