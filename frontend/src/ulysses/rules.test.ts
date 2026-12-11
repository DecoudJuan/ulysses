import { describe, expect, it } from "vitest";
import { assignSlots, type Rule } from "ulysses-off-chain";
import {
  freezeRules,
  unfreezeRules,
  withAddedMerchant,
  withApprovalThreshold,
  withCap,
  withExpiry,
  withHours,
  withMerchantCaps,
  withoutMerchant,
  withPaymentCap,
  withPaymentCount,
} from "./rules";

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

  it("sets and drops the per-payment cap", () => {
    expect(withPaymentCap(base, 5).filter((r) => r.kind === "paymentCap")).toEqual([{ kind: "paymentCap", ada: 5 }]);
    expect(withPaymentCap(withPaymentCap(base, 5), null).some((r) => r.kind === "paymentCap")).toBe(false);
  });

  it("per-merchant caps: set, change to a free slot, drop", () => {
    const one = withMerchantCaps(base, [{ merchant: A, ada: 10 }]);
    expect(one.find((r) => r.kind === "merchantCaps")).toEqual({ kind: "merchantCaps", caps: [{ merchant: A, ada: 10 }] });
    const placed = assignSlots(base, one);
    const changed = withMerchantCaps(placed, [{ merchant: A, ada: 5 }]);
    const moved = assignSlots(placed, changed).find((r) => r.kind === "merchantCaps") as { slot?: number };
    const before = placed.find((r) => r.kind === "merchantCaps") as { slot?: number };
    expect(moved.slot).toBeDefined();
    expect(moved.slot).not.toBe(before.slot);
    expect(withMerchantCaps(one, []).some((r) => r.kind === "merchantCaps")).toBe(false);
  });

  it("sets, replaces and drops the payment window and the payment count", () => {
    const w = withHours(base, { fromHour: 12, toHour: 21 });
    expect(w.filter((r) => r.kind === "hours")).toEqual([{ kind: "hours", fromHour: 12, toHour: 21 }]);
    expect(withHours(w, { fromHour: 11, toHour: 1 }).filter((r) => r.kind === "hours")).toEqual([
      { kind: "hours", fromHour: 11, toHour: 1 },
    ]);
    expect(withHours(w, null).some((r) => r.kind === "hours")).toBe(false);
    expect(withPaymentCount(base, 10).filter((r) => r.kind === "payCount")).toEqual([{ kind: "payCount", max: 10 }]);
    expect(withPaymentCount(withPaymentCount(base, 10), null).some((r) => r.kind === "payCount")).toBe(false);
  });

  it("a new expiry date moves to the other slot; dropping it removes the clause", () => {
    const placed = assignSlots(base, withExpiry(base, 1_800_000_000_000));
    const before = placed.find((r) => r.kind === "expiry") as { slot?: number };
    expect(before.slot).toBe(0);
    const moved = assignSlots(placed, withExpiry(placed, 1_900_000_000_000)).find((r) => r.kind === "expiry") as {
      slot?: number;
    };
    expect(moved.slot).toBe(1);
    expect(withExpiry(placed, null).some((r) => r.kind === "expiry")).toBe(false);
  });

  it("freeze and unfreeze are inverse", () => {
    expect(unfreezeRules(freezeRules(base))).toEqual(base);
  });
});
