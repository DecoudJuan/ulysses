import { agentIdentityOf, agentKeyStorageKey, parseAgentKeyFile } from "./agentKeyFile";

/**
 * Agent keys kept in this browser's localStorage. Nothing here is ever sent
 * anywhere or put in a URL: only the public address leaves, in the command the
 * /crear wizard shows.
 *
 * - `ulysses.agentKey.<walletAddress>`: the phrase of an own wallet's agent.
 * - `ulysses.pendingAgentKey.<ownerKeyHash>`: a key the wizard made for a
 *   wallet that does not exist yet. One per owner, reused until a wallet binds
 *   it, so running the same command again still matches.
 */
type KeyStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const pendingAgentKeyStorageKey = (ownerKeyHash: string) => `ulysses.pendingAgentKey.${ownerKeyHash}`;

interface PendingKey {
  words: string[];
  keyHash: string;
  address: string;
}

function readPending(storage: KeyStorage, ownerKeyHash: string): PendingKey | null {
  try {
    const raw = storage.getItem(pendingAgentKeyStorageKey(ownerKeyHash));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<PendingKey>;
    if (!Array.isArray(v.words) || typeof v.keyHash !== "string" || typeof v.address !== "string") return null;
    if (!parseAgentKeyFile(v.words.join(" ")).ok) return null;
    return { words: v.words, keyHash: v.keyHash, address: v.address };
  } catch {
    return null;
  }
}

/**
 * The agent key the wizard passes to `create --agent`: the stored one for this
 * owner, or a new one. Returns only its public part.
 */
export async function pendingAgentKey(
  storage: KeyStorage,
  ownerKeyHash: string,
  brew: () => string[],
  identity: (words: string[]) => Promise<{ address: string; keyHash: string }> = agentIdentityOf,
): Promise<{ address: string; keyHash: string }> {
  const stored = readPending(storage, ownerKeyHash);
  if (stored) return { address: stored.address, keyHash: stored.keyHash };
  const words = brew();
  const { address, keyHash } = await identity(words);
  storage.setItem(pendingAgentKeyStorageKey(ownerKeyHash), JSON.stringify({ words, keyHash, address }));
  // A browser that drops what it is given (storage full or blocked) would let
  // the command name an agent whose phrase exists nowhere: no --agent then.
  if (readPending(storage, ownerKeyHash)?.keyHash !== keyHash) throw new Error("The agent key could not be kept in this browser.");
  return { address, keyHash };
}

/**
 * Once the wallet exists: moves the wizard's key to that wallet, if it is the
 * wallet's agent. True when bound. A wallet made with another key (the CLI's
 * own agent.key) leaves the pending key where it is.
 */
export function bindPendingAgentKey(
  storage: KeyStorage,
  ownerKeyHash: string,
  wallet: { walletAddress: string; agentKeyHash: string },
): boolean {
  const pending = readPending(storage, ownerKeyHash);
  if (!pending || pending.keyHash !== wallet.agentKeyHash) return false;
  storage.setItem(agentKeyStorageKey(wallet.walletAddress), pending.words.join(" "));
  storage.removeItem(pendingAgentKeyStorageKey(ownerKeyHash));
  return true;
}

/** The phrase stored for a wallet, if any and well formed. */
export function storedAgentWords(storage: KeyStorage, walletAddress: string): string[] | null {
  const raw = storage.getItem(agentKeyStorageKey(walletAddress));
  if (!raw) return null;
  const parsed = parseAgentKeyFile(raw);
  return parsed.ok ? parsed.words : null;
}
