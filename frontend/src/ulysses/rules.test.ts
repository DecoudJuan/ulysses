import { describe, expect, it } from "vitest";
import type { Rule } from "ulysses-off-chain";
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
  it("adding a merchant keeps the slot of the list", () => {
    const next = withAddedMerchant(base, B);
    expect(next.find((r) => r.kind === "merchants")).toEqual({ kind: "merchants", merchants: [A, B], slot: 0 });
  });

  it("removing a merchant keeps the slot and leaves the freeze rule alone", () => {
    const frozen = freezeRules(withAddedMerchant(base, B));
    const next = withoutMerchant(frozen, A);
    const lists = next.filter((r) => r.kind === "merchants");
    expect(lists).toContainEqual({ kind: "merchants", merchants: [B], slot: 0 });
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
