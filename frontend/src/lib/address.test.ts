import { describe, expect, it } from "vitest";
import { bech32 } from "bech32";
import { validateDisplayName, validateMerchantAddress } from "./address";

let seed = 0;
function makeAddress(prefix: string): string {
  seed += 1;
  const bytes = new Uint8Array(57).fill(seed % 251);
  return bech32.encode(prefix, bech32.toWords(bytes), 1000);
}

const preprodMerchant = makeAddress("addr_test");
const preprodOther = makeAddress("addr_test");
const walletAddress = makeAddress("addr_test");
const agentAddress = makeAddress("addr_test");
const recoveryAddress = makeAddress("addr_test");

const baseCtx = {
  excludedAddresses: [walletAddress, agentAddress, recoveryAddress],
  existingMerchants: [] as string[],
};

describe("validateMerchantAddress", () => {
  it("accepts a well-formed preprod payment address", () => {
    const result = validateMerchantAddress(preprodMerchant, baseCtx);
    expect(result.ok).toBe(true);
  });

  it("rejects_mainnet_address_on_preprod", () => {
    const mainnet = makeAddress("addr");
    const result = validateMerchantAddress(mainnet, baseCtx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/mainnet/i);
  });

  it("rejects_bad_checksum", () => {
    const broken = preprodMerchant.slice(0, -1) + (preprodMerchant.endsWith("q") ? "p" : "q");
    const result = validateMerchantAddress(broken, baseCtx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/bech32|checksum/i);
  });

  it("rejects_stake_address", () => {
    const stake = makeAddress("stake_test");
    const result = validateMerchantAddress(stake, baseCtx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/stake/i);
  });

  it("rejects_own_wallet_as_merchant", () => {
    const result = validateMerchantAddress(walletAddress, baseCtx);
    expect(result.ok).toBe(false);
  });

  it("rejects own agent key and recovery address as merchant too", () => {
    expect(validateMerchantAddress(agentAddress, baseCtx).ok).toBe(false);
    expect(validateMerchantAddress(recoveryAddress, baseCtx).ok).toBe(false);
  });

  it("rejects_duplicate_merchant", () => {
    const ctx = { ...baseCtx, existingMerchants: [preprodMerchant] };
    const result = validateMerchantAddress(preprodMerchant, ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/ya está/i);
  });

  it("rejects duplicates by normalized address, ignoring surrounding whitespace", () => {
    const ctx = { ...baseCtx, existingMerchants: [preprodMerchant] };
    const result = validateMerchantAddress(`  ${preprodMerchant}  `, ctx);
    expect(result.ok).toBe(false);
  });

  it("rejects addresses with embedded whitespace", () => {
    const result = validateMerchantAddress(`${preprodMerchant.slice(0, 5)} ${preprodMerchant.slice(5)}`, baseCtx);
    expect(result.ok).toBe(false);
  });

  it("rejects loose text", () => {
    const result = validateMerchantAddress("not an address", baseCtx);
    expect(result.ok).toBe(false);
  });

  it("distinct merchants are both accepted", () => {
    expect(validateMerchantAddress(preprodOther, baseCtx).ok).toBe(true);
  });
});

describe("validateDisplayName", () => {
  it("accepts a normal short name", () => {
    expect(validateDisplayName("clima-api").ok).toBe(true);
  });

  it("rejects an empty name", () => {
    expect(validateDisplayName("   ").ok).toBe(false);
  });

  it("rejects a name over 40 characters", () => {
    expect(validateDisplayName("a".repeat(41)).ok).toBe(false);
  });

  it("rejects HTML-bearing names", () => {
    expect(validateDisplayName('<img src=x onerror=alert(1)>').ok).toBe(false);
  });
});
