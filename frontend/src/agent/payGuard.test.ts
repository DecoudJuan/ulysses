import { afterEach, describe, expect, it, vi } from "vitest";
import { beginPay, checkPayGuard, endPay, _resetPayGuard } from "./payGuard";

const to = "addr_test1_merchant";
const lovelace = 1_000_000n;

afterEach(() => {
  _resetPayGuard();
  vi.useRealTimers();
});

describe("pay_is_single_flight", () => {
  it("rejects a second pay while one is in flight", () => {
    expect(checkPayGuard(to, lovelace).ok).toBe(true);
    beginPay(to, lovelace);
    expect(checkPayGuard("addr_test1_other", 2_000_000n).ok).toBe(false);
  });

  it("allows a new pay once the in-flight one ends", () => {
    beginPay(to, lovelace);
    endPay();
    expect(checkPayGuard("addr_test1_other", 2_000_000n).ok).toBe(true);
  });
});

describe("duplicate_intent_not_resent", () => {
  it("rejects the same destination and amount within 60s", () => {
    beginPay(to, lovelace);
    endPay();
    const result = checkPayGuard(to, lovelace);
    expect(result.ok).toBe(false);
  });

  it("allows the same destination with a different amount", () => {
    beginPay(to, lovelace);
    endPay();
    expect(checkPayGuard(to, 2_000_000n).ok).toBe(true);
  });

  it("allows a repeat after the dedupe window passes", () => {
    vi.useFakeTimers();
    beginPay(to, lovelace);
    endPay();
    vi.advanceTimersByTime(61_000);
    expect(checkPayGuard(to, lovelace).ok).toBe(true);
  });
});

describe("pay_rate_limited", () => {
  it("rejects after 5 calls within a minute", () => {
    for (let i = 0; i < 5; i++) {
      const addr = `addr_test1_merchant_${i}`;
      expect(checkPayGuard(addr, lovelace).ok).toBe(true);
      beginPay(addr, lovelace);
      endPay();
    }
    expect(checkPayGuard("addr_test1_merchant_6", lovelace).ok).toBe(false);
  });
});
