import { describe, expect, it } from "vitest";
import type { Rule } from "ulysses-off-chain";
import { freezeRules, hasMerchantList, isFrozenRules, unfreezeRules, withoutMerchant } from "./rules";

const A = "addr_test1_a";
const base: Rule[] = [
  { kind: "cap", ada: 20 },
  { kind: "merchants", merchants: [A], slot: 0 },
  { kind: "fee" },
];

describe("freeze and unfreeze (C1, A2)", () => {
  it("freezing twice adds a single freeze rule", () => {
    const once = freezeRules(base);
    expect(isFrozenRules(once)).toBe(true);
    // A second empty rule only makes the factory refuse the change.
    expect(freezeRules(once)).toBe(once);
  });

  it("unfreezing keeps the merchant list", () => {
    expect(unfreezeRules(freezeRules(base))).toEqual(base);
  });

  it("refuses to unfreeze into a wallet with no merchant list (the agent could pay anyone)", () => {
    const emptied = withoutMerchant(base, A);
    expect(isFrozenRules(emptied)).toBe(true);
    expect(hasMerchantList(emptied)).toBe(false);
    expect(() => unfreezeRules(emptied)).toThrow(/Agregá un comercio/);
  });

  it("removing the last merchant leaves no merchant list", () => {
    expect(hasMerchantList(base)).toBe(true);
    expect(hasMerchantList(withoutMerchant(base, A))).toBe(false);
  });
});
