import { describe, expect, it } from "vitest";
import { sameRules } from "./sameRules";

describe("sameRules", () => {
  it("is true for equal lists, whatever the key order, with bigints", () => {
    expect(sameRules([{ kind: "cap", lovelace: 20_000_000n }], [{ lovelace: 20_000_000n, kind: "cap" }])).toBe(true);
  });

  it("notices a changed value, an added rule or a new order", () => {
    const cap = { kind: "cap", lovelace: 20_000_000n };
    const merchants = { kind: "merchants", addresses: ["a", "b"] };
    expect(sameRules([cap], [{ ...cap, lovelace: 10_000_000n }])).toBe(false);
    expect(sameRules([cap], [cap, merchants])).toBe(false);
    expect(sameRules([cap, merchants], [merchants, cap])).toBe(false);
    expect(sameRules([merchants], [{ kind: "merchants", addresses: ["b", "a"] }])).toBe(false);
  });
});
