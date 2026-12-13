import { afterEach, describe, expect, it } from "vitest";
import { _resetPayGuard, beginPay, checkPayGuard, endPay, forgetPayAttempt, setOwnerOp } from "./payGuard";
import { toolLabel } from "../lib/toolLabel";

const gpu = "addr_test1_gpu";
const big = 15_000_000n;

afterEach(() => _resetPayGuard());

describe("owner transaction in flight (C1)", () => {
  it("holds agent payments while the owner freezes, with a clear reason", () => {
    setOwnerOp({ es: "congelando", en: "freezing" });
    const es = checkPayGuard(gpu, 1_000_000n, "es");
    expect(es.ok).toBe(false);
    expect(!es.ok && es.reason).toMatch(/congelando la wallet/);
    // The same refusal reaches an English owner in English.
    const en = checkPayGuard(gpu, 1_000_000n, "en");
    expect(!en.ok && en.reason).toMatch(/freezing the wallet/);
  });

  it("lets payments through once the owner transaction is confirmed", () => {
    setOwnerOp({ es: "congelando", en: "freezing" });
    setOwnerOp(null);
    expect(checkPayGuard(gpu, 1_000_000n).ok).toBe(true);
  });
});

describe("owner signing an approval (C3)", () => {
  it("holds agent payments while the owner signs a big payment", () => {
    setOwnerOp("firmando un pago de");
    expect(checkPayGuard(gpu, big).ok).toBe(false);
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
    expect(toolLabel("pay", "output-available", { status: "sent", txHash: "abc" }, "es")).toBe("Pagó");
    expect(toolLabel("pay", "output-error", undefined, "es")).toBe("Intentó pagar");
    expect(toolLabel("use_gpu", "output-available", { status: "pending_approval" }, "es")).toBe("Pidió tu aprobación");
    expect(toolLabel("pay", "input-available", undefined, "es")).toBe("Pagando…");
  });

  it("says the same in English", () => {
    expect(toolLabel("pay", "output-available", { status: "sent", txHash: "abc" }, "en")).toBe("Paid");
    expect(toolLabel("pay", "output-error", undefined, "en")).toBe("Tried to pay");
    expect(toolLabel("use_gpu", "output-available", { status: "pending_approval" }, "en")).toBe("Asked for your approval");
    expect(toolLabel("pay", "input-available", undefined, "en")).toBe("Paying…");
  });

  it("reading tools keep their label", () => {
    expect(toolLabel("get_balance", "output-error", undefined, "es")).toBe("Consultó el saldo");
  });
});
