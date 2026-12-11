import { describe, expect, it } from "vitest";
import { listboxKey } from "./listboxKey";

describe("listboxKey", () => {
  it("moves with the arrows and stops at the ends", () => {
    expect(listboxKey("ArrowDown", 0, 3)).toBe(1);
    expect(listboxKey("ArrowDown", 2, 3)).toBe(2);
    expect(listboxKey("ArrowUp", 1, 3)).toBe(0);
    expect(listboxKey("ArrowUp", 0, 3)).toBe(0);
  });

  it("jumps with Home and End", () => {
    expect(listboxKey("Home", 2, 3)).toBe(0);
    expect(listboxKey("End", 0, 3)).toBe(2);
  });

  it("selects with Enter and Space, closes with Escape, lets Tab through", () => {
    expect(listboxKey("Enter", 1, 3)).toBe("select");
    expect(listboxKey(" ", 1, 3)).toBe("select");
    expect(listboxKey("Escape", 1, 3)).toBe("close");
    expect(listboxKey("Tab", 1, 3)).toBe("tab");
    expect(listboxKey("a", 1, 3)).toBeNull();
  });
});
