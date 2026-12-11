import { describe, expect, it } from "vitest";
import { SLOT_CONFIG_NETWORK } from "@meshsdk/core";
import { isApprovalExpired, validUntilFromSlot } from "./approvalExpiry";

describe("validUntilFromSlot", () => {
  it("turns the TTL slot into the moment it starts (preprod clock)", () => {
    const cfg = SLOT_CONFIG_NETWORK.preprod;
    const slot = BigInt(cfg.zeroSlot + 1_000);
    expect(validUntilFromSlot(slot)).toBe(cfg.zeroTime + 1_000 * cfg.slotLength);
  });

  it("is null for a transaction without TTL", () => {
    expect(validUntilFromSlot(null)).toBeNull();
  });
});

describe("isApprovalExpired", () => {
  const until = 1_000_000;
  it("is live well before the end", () => {
    expect(isApprovalExpired(until, until - 60_000)).toBe(false);
  });
  it("counts as expired a little early: signing and reaching a block take time", () => {
    expect(isApprovalExpired(until, until - 5_000)).toBe(true);
    expect(isApprovalExpired(until, until + 1)).toBe(true);
  });
  it("never expires without a known end", () => {
    expect(isApprovalExpired(null, until)).toBe(false);
    expect(isApprovalExpired(undefined, until)).toBe(false);
  });
});
