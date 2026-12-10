import { describe, expect, it } from "vitest";
import {
  parseAdaToLovelace,
  validateApprovalThreshold,
  validateCapMenuChoice,
  validatePaymentAmount,
} from "./amount";

describe("parseAdaToLovelace", () => {
  it("parses a whole number of ADA", () => {
    const r = parseAdaToLovelace("10");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.lovelace).toBe(10_000_000n);
  });

  it("parses up to 6 decimals exactly", () => {
    const r = parseAdaToLovelace("1.5");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.lovelace).toBe(1_500_000n);
  });

  it("rejects more than 6 decimals", () => {
    expect(parseAdaToLovelace("1.1234567").ok).toBe(false);
  });

  it("rejects zero and negative amounts", () => {
    expect(parseAdaToLovelace("0").ok).toBe(false);
    expect(parseAdaToLovelace("-1").ok).toBe(false);
  });

  it("rejects non-numeric input", () => {
    expect(parseAdaToLovelace("abc").ok).toBe(false);
  });

  it("rejects below the 1 tADA minimum", () => {
    expect(parseAdaToLovelace("0.5").ok).toBe(false);
  });
});

describe("validatePaymentAmount", () => {
  const ctx = {
    capRemaining: 5_000_000n,
    walletLovelace: 100_000_000n,
    agentFeeBalance: 38_000_000n,
  };

  it("accepts an amount within cap and balance", () => {
    expect(validatePaymentAmount("1", ctx).ok).toBe(true);
  });

  it("rejects an amount over what remains of the cap", () => {
    expect(validatePaymentAmount("6", ctx).ok).toBe(false);
  });

  it("rejects an amount over the wallet balance", () => {
    const poor = { ...ctx, capRemaining: null, walletLovelace: 500_000n };
    expect(validatePaymentAmount("1", poor).ok).toBe(false);
  });

  it("rejects when the agent key has no tADA for fees", () => {
    const noFees = { ...ctx, agentFeeBalance: 0n };
    expect(validatePaymentAmount("1", noFees).ok).toBe(false);
  });
});

describe("validateCapMenuChoice", () => {
  it("accepts menu values", () => {
    for (const ada of [5n, 10n, 20n, 40n, 80n]) {
      expect(validateCapMenuChoice(ada * 1_000_000n).ok).toBe(true);
    }
  });

  it("rejects values outside the menu", () => {
    expect(validateCapMenuChoice(15_000_000n).ok).toBe(false);
  });
});

describe("validateApprovalThreshold", () => {
  it("accepts a threshold strictly between 0 and the cap", () => {
    expect(validateApprovalThreshold(5_000_000n, 10_000_000n).ok).toBe(true);
  });

  it("rejects a threshold at or above the cap", () => {
    expect(validateApprovalThreshold(10_000_000n, 10_000_000n).ok).toBe(false);
  });

  it("rejects a zero threshold", () => {
    expect(validateApprovalThreshold(0n, 10_000_000n).ok).toBe(false);
  });
});
