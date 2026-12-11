import { describe, expect, it } from "vitest";
import { assignSlots, type Rule } from "ulysses-off-chain";
import { freezeRules, unfreezeRules, withAddedMerchant, withApprovalThreshold, withCap, withoutMerchant } from "./rules";

const A = "addr_test1_a";
const B = "addr_test1_b";
const base: Rule[] = [
  { kind: "cap", ada: 20 },
  { kind: "merchants", merchants: [A], slot: 0 },
  { kind: "bigPayment", thresholdAda: 10 },
  { kind: "fee" },
];

describe("rule edits from the settings modal", () => {
  // A rule kept in place cannot change its data on chain, so a changed list
  // must leave its slot; the builder (assignSlots) moves it to a free one.
  it("a changed merchant list moves to a free slot", () => {
    const next = withAddedMerchant(base, B);
    expect(next.find((r) => r.kind === "merchants")).toEqual({ kind: "merchants", merchants: [A, B] });
    const slotted = assignSlots(base, next).find((r) => r.kind === "merchants") as { slot?: number };
    expect(slotted.slot).toBeDefined();
    expect(slotted.slot).not.toBe(0);
  });

  it("removing a merchant moves the list too and leaves the freeze rule alone", () => {
    const withB: Rule[] = base.map((r) => (r.kind === "merchants" ? { ...r, merchants: [A, B] } : r));
    const frozen = freezeRules(withB);
    const next = withoutMerchant(frozen, A);
    const lists = next.filter((r) => r.kind === "merchants");
    expect(lists).toContainEqual({ kind: "merchants", merchants: [B] });
    expect(lists).toContainEqual({ kind: "merchants", merchants: [] });
  });

  it("sets, replaces and drops the approval threshold", () => {
    expect(withApprovalThreshold(base, 20).filter((r) => r.kind === "bigPayment")).toEqual([{ kind: "bigPayment", thresholdAda: 20 }]);
    expect(withApprovalThreshold(base, null).some((r) => r.kind === "bigPayment")).toBe(false);
  });

  it("changing the cap touches only the cap", () => {
    const next = withCap(base, 5);
    expect(next.find((r) => r.kind === "cap")).toEqual({ kind: "cap", ada: 5 });
    expect(next.filter((r) => r.kind !== "cap")).toEqual(base.filter((r) => r.kind !== "cap"));
  });

  it("freeze and unfreeze are inverse", () => {
    expect(unfreezeRules(freezeRules(base))).toEqual(base);
  });
});
