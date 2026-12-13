import { beforeEach, describe, expect, it } from "vitest";
import { appendHistory, loadHistory, setHistoryScope, updateHistory, type HistoryEntry } from "./history";

const DEMO = "addr_test1_demo_wallet";
const OWN = "addr_test1_own_wallet";

const entry = (id: string, extra: Partial<HistoryEntry> = {}): HistoryEntry =>
  ({ id, at: 1, kind: "accepted", to: "addr_test1_m", lovelace: 1_000_000n, txHash: id, confirmation: "sent", ...extra }) as HistoryEntry;

beforeEach(() => {
  localStorage.clear();
  setHistoryScope(null, null);
});

describe("history per wallet (review 3)", () => {
  it("each wallet sees only its own entries; old entries without a wallet are the demo's", () => {
    localStorage.setItem(
      "ulysses.history.v1",
      JSON.stringify([{ id: "old", at: 1, kind: "rejected-by-owner", to: "x", lovelace: { __bigint__: "5" } }]),
    );
    setHistoryScope(OWN, DEMO);
    appendHistory(entry("own-1"));
    expect(loadHistory().map((e) => e.id)).toEqual(["own-1"]);

    setHistoryScope(DEMO, DEMO);
    appendHistory(entry("demo-1"));
    expect(loadHistory().map((e) => e.id)).toEqual(["demo-1", "old"]);
  });

  it("an update reaches an entry of another wallet (a confirmation that lands after switching)", () => {
    setHistoryScope(OWN, DEMO);
    appendHistory(entry("own-1"));
    setHistoryScope(DEMO, DEMO);
    updateHistory("own-1", { confirmation: "confirmed" });
    setHistoryScope(OWN, DEMO);
    expect(loadHistory()[0]).toMatchObject({ id: "own-1", confirmation: "confirmed" });
  });
});

describe("a corrupt stored history (review 3)", () => {
  it("is read as empty, not crashed on", () => {
    for (const raw of ["{not json", "{}", '"text"', "42", "null"]) {
      localStorage.setItem("ulysses.history.v1", raw);
      expect(loadHistory()).toEqual([]);
    }
  });

  it("keeps the valid entries and skips the broken ones", () => {
    localStorage.setItem(
      "ulysses.history.v1",
      JSON.stringify([
        { id: "ok", at: 1, kind: "rejected-by-owner", to: "x", lovelace: { __bigint__: "5" } },
        { id: "no-amount", at: 1, kind: "rejected-by-owner", to: "x" },
        null,
        { id: "bad-kind", at: 1, kind: "stolen", to: "x", lovelace: { __bigint__: "5" } },
      ]),
    );
    expect(loadHistory().map((e) => e.id)).toEqual(["ok"]);
    // Writing again keeps working.
    appendHistory(entry("new"));
    expect(loadHistory().map((e) => e.id)).toEqual(["new", "ok"]);
  });
});
