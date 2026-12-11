import { describe, expect, it } from "vitest";
import { bech32 } from "bech32";
import { paymentCredential, validateMerchantAddress } from "./address";

/** A base address: header, 28-byte payment part, 28-byte stake part. */
function address(payment: number, stake: number): string {
  const bytes = [0x00, ...new Array(28).fill(payment), ...new Array(28).fill(stake)];
  return bech32.encode("addr_test", bech32.toWords(bytes), 1000);
}

describe("the agent key can never be a merchant (A3)", () => {
  const agent = address(7, 1);
  const ctx = { excludedAddresses: [agent], existingMerchants: [] as string[] };

  it("rejects the agent address itself", () => {
    expect(validateMerchantAddress(agent, ctx).ok).toBe(false);
  });

  it("rejects the agent key under another stake part (same payment credential)", () => {
    const sameKeyOtherStake = address(7, 9);
    expect(sameKeyOtherStake).not.toBe(agent);
    expect(validateMerchantAddress(sameKeyOtherStake, ctx).ok).toBe(false);
  });

  it("accepts an unrelated address", () => {
    expect(validateMerchantAddress(address(8, 1), ctx).ok).toBe(true);
  });

  it("an empty excluded entry (no agent key in this browser) excludes nothing", () => {
    expect(validateMerchantAddress(address(8, 1), { excludedAddresses: [""], existingMerchants: [] }).ok).toBe(true);
  });
});

describe("paymentCredential", () => {
  it("is the 28 bytes after the header, in hex", () => {
    expect(paymentCredential(address(0xab, 1))).toBe("ab".repeat(28));
  });
  it("is null for something that is not an address", () => {
    expect(paymentCredential("not an address")).toBeNull();
  });
});
