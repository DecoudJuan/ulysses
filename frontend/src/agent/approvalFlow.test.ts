import { afterEach, describe, expect, it } from "vitest";
import { _resetPayGuard, beginPay, checkPayGuard, endPay, forgetPayAttempt, notePayAttempt, setOwnerOp } from "./payGuard";
import { enqueueApproval } from "./useApprovalQueue";
import { toolLabel } from "../lib/toolLabel";

const gpu = "addr_test1_gpu";
const big = 15_000_000n;

afterEach(() => _resetPayGuard());

describe("owner transaction in flight (C1)", () => {
  it("holds agent payments while the owner freezes, with a clear reason", () => {
    setOwnerOp("congelando");
    const result = checkPayGuard(gpu, 1_000_000n);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/congelando la wallet/);
  });

  it("lets payments through once the owner transaction is confirmed", () => {
    setOwnerOp("congelando");
    setOwnerOp(null);
    expect(checkPayGuard(gpu, 1_000_000n).ok).toBe(true);
  });
});

describe("approval requests are not duplicated (C3)", () => {
  it("a pending approval counts as an attempt: the same request within the minute is refused", () => {
    notePayAttempt(gpu, big);
    expect(checkPayGuard(gpu, big).ok).toBe(false);
  });

  it("the queue keeps one request per destination and amount", () => {
    let queue = enqueueApproval([], { to: gpu, lovelace: big, toolCallId: "a" }, 1);
    queue = enqueueApproval(queue, { to: gpu, lovelace: big, toolCallId: "b" }, 2);
    expect(queue).toHaveLength(1);
    queue = enqueueApproval(queue, { to: gpu, lovelace: 20_000_000n, toolCallId: "c" }, 3);
    expect(queue).toHaveLength(2);
  });
});

describe("a refused payment can be retried (M11)", () => {
  it("forgetting the attempt allows the same payment again", () => {
    beginPay(gpu, 1_000_000n);
    endPay();
    expect(checkPayGuard(gpu, 1_000_000n).ok).toBe(false);
    forgetPayAttempt(gpu, 1_000_000n);
    expect(checkPayGuard(gpu, 1_000_000n).ok).toBe(true);
  });
});

describe("the chat says what a paying tool really did (C3)", () => {
  it("'Pagó' only with a transaction", () => {
    expect(toolLabel("pay", "output-available", { status: "sent", txHash: "abc" })).toBe("Pagó");
    expect(toolLabel("pay", "output-error")).toBe("Intentó pagar");
    expect(toolLabel("use_gpu", "output-available", { status: "pending_approval" })).toBe("Pidió tu aprobación");
    expect(toolLabel("pay", "input-available")).toBe("Pagando…");
  });

  it("reading tools keep their label", () => {
    expect(toolLabel("get_balance", "output-error")).toBe("Consultó el saldo");
  });
});
