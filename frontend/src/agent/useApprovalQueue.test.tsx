import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { useApprovalQueue } from "./useApprovalQueue";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Queue = ReturnType<typeof useApprovalQueue>;

function mount(): { q: Queue } {
  const box = {} as { q: Queue };
  function Probe() {
    box.q = useApprovalQueue();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
  return box;
}

describe("useApprovalQueue (review 3)", () => {
  it("a check taken from an older render still sees a request made after it", () => {
    const box = mount();
    // Both tool calls of one model step get the same render's function.
    const staleCheck = box.q.isPendingOrRecent;
    act(() => {
      box.q.request({ to: "addr_gpu", lovelace: 15_000_000n, toolCallId: "a" });
    });
    expect(staleCheck("addr_gpu", 15_000_000n)).toBe(true);
  });

  it("an expired request leaves no cooldown; a rejected one does", () => {
    const box = mount();
    let id = "";
    act(() => {
      id = box.q.request({ to: "addr_gpu", lovelace: 1n, toolCallId: "a" });
    });
    act(() => box.q.resolve(id, { expired: true }));
    expect(box.q.isPendingOrRecent("addr_gpu", 1n)).toBe(false);
    act(() => {
      id = box.q.request({ to: "addr_gpu", lovelace: 1n, toolCallId: "b" });
    });
    act(() => box.q.resolve(id));
    expect(box.q.isPendingOrRecent("addr_gpu", 1n)).toBe(true);
  });
});
