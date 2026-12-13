import { describe, expect, it, vi } from "vitest";
import { walletGate } from "./walletGate";

const demo = { name: "demo" };
const own = { name: "own" };

describe("walletGate (review 3)", () => {
  it("drops a late read of the wallet that is no longer on screen", () => {
    const apply = vi.fn();
    const gate = walletGate<object, string>(apply);
    gate.show(demo);
    const late = gate.setterFor(demo); // a payment confirmation still in flight
    gate.show(own);
    late("demo balance");
    expect(apply).not.toHaveBeenCalled();
    gate.setterFor(own)("own balance");
    expect(apply).toHaveBeenCalledWith("own balance");
  });

  it("drops a poll that started before a fresher read", () => {
    const apply = vi.fn();
    const gate = walletGate<object, string>(apply);
    gate.show(demo);
    const poll = gate.pollFor(demo);
    gate.setterFor(demo)("after the payment");
    poll("before the payment");
    expect(apply.mock.calls).toEqual([["after the payment"]]);
  });

  it("applies a poll when nothing else changed", () => {
    const apply = vi.fn();
    const gate = walletGate<object, string>(apply);
    gate.show(demo);
    gate.show(demo); // re-renders do not invalidate it
    gate.pollFor(demo)("fresh");
    expect(apply).toHaveBeenCalledWith("fresh");
  });
});
