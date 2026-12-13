// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { MeshWallet } from "@meshsdk/core";
import { agentKeyFileText, agentKeyStorageKey, parseAgentKeyFile } from "./agentKeyFile";
import { bindPendingAgentKey, pendingAgentKey, pendingAgentKeyStorageKey, storedAgentWords } from "./agentKeyStore";

class MemoryStorage {
  map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
}

const OWNER = "a".repeat(56);
const WALLET = "addr_test1wallet";
// Keys brewed for the test, never real ones.
const brew = () => MeshWallet.brew() as string[];

let storage: MemoryStorage;
beforeEach(() => {
  storage = new MemoryStorage();
});

describe("pendingAgentKey", () => {
  it("brews a key, stores it for the owner and returns only its public part", async () => {
    const pub = await pendingAgentKey(storage, OWNER, brew);
    expect(Object.keys(pub).sort()).toEqual(["address", "keyHash"]);
    expect(pub.keyHash).toMatch(/^[0-9a-f]{56}$/);
    expect(pub.address).toMatch(/^addr_test1/);
    expect(storage.getItem(pendingAgentKeyStorageKey(OWNER))).toContain(pub.keyHash);
  });

  it("reuses the stored key, so the same command still matches", async () => {
    const first = await pendingAgentKey(storage, OWNER, brew);
    let brewed = 0;
    const second = await pendingAgentKey(storage, OWNER, () => {
      brewed++;
      return brew();
    });
    expect(second).toEqual(first);
    expect(brewed).toBe(0);
  });

  it("fails, rather than name a key it could not keep, when storage drops writes (review 3)", async () => {
    const dropping = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
    await expect(pendingAgentKey(dropping, OWNER, brew)).rejects.toThrow(/could not be kept/);
  });

  it("replaces a damaged entry", async () => {
    storage.setItem(pendingAgentKeyStorageKey(OWNER), "{not json");
    const pub = await pendingAgentKey(storage, OWNER, brew);
    expect(pub.keyHash).toMatch(/^[0-9a-f]{56}$/);
  });
});

describe("bindPendingAgentKey", () => {
  it("moves the key to the wallet whose agent it is", async () => {
    const pub = await pendingAgentKey(storage, OWNER, brew);
    expect(bindPendingAgentKey(storage, OWNER, { walletAddress: WALLET, agentKeyHash: pub.keyHash })).toBe(true);
    expect(storage.getItem(pendingAgentKeyStorageKey(OWNER))).toBeNull();
    const words = storedAgentWords(storage, WALLET);
    expect(words).toHaveLength(24);
    expect(storage.getItem(agentKeyStorageKey(WALLET))).toBe(words!.join(" "));
    // Exported, it is what the CLI writes and reads.
    expect(parseAgentKeyFile(agentKeyFileText(words!))).toEqual({ ok: true, words });
  });

  it("leaves it alone for a wallet with another agent", async () => {
    await pendingAgentKey(storage, OWNER, brew);
    expect(bindPendingAgentKey(storage, OWNER, { walletAddress: WALLET, agentKeyHash: "b".repeat(56) })).toBe(false);
    expect(storage.getItem(pendingAgentKeyStorageKey(OWNER))).not.toBeNull();
    expect(storedAgentWords(storage, WALLET)).toBeNull();
  });

  it("does nothing when this browser made no key", () => {
    expect(bindPendingAgentKey(storage, OWNER, { walletAddress: WALLET, agentKeyHash: "b".repeat(56) })).toBe(false);
    expect(storage.map.size).toBe(0);
  });
});
