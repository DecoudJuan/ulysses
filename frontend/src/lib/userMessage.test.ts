import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UlyssesError } from "ulysses-off-chain";
import {
  adminMessage,
  CLAUSE_TEXT,
  chatErrorMessage,
  MSG,
  userMessage,
  UserFacingError,
  withLaceTimeout,
} from "./userMessage";

// These assert the Spanish copy; the site language is English by default.
beforeEach(() => localStorage.setItem("ulysses.lang", "es"));

const wrapped = (reason: ConstructorParameters<typeof UlyssesError>[0], english: string, cause: unknown) =>
  new UlyssesError(reason, english, cause);

describe("userMessage: no English reaches the UI", () => {
  it.each([
    ["cap", "Over the budget of this period."],
    ["merchant", "That address is not an allowed merchant."],
    ["frozen", "The wallet is frozen."],
    ["closed", "The wallet is closed or not created yet."],
  ] as const)("a %s refusal shows its clause in Spanish", (reason, english) => {
    const text = userMessage(new UlyssesError(reason, english));
    expect(text).toBe(CLAUSE_TEXT[reason]);
    expect(text).not.toContain(english);
  });

  it("an unknown refusal on spent inputs says to wait, not 'rejected'", () => {
    const err = wrapped("unknown", "The wallet's rules rejected this payment.", new Error("ConwayUtxowFailure (BadInputsUTxO ...)"));
    expect(userMessage(err)).toBe(MSG.spentInputs);
  });

  it("a Lace decline (CIP-30 object) reads as a cancelled signature", () => {
    expect(userMessage({ code: 2, info: "user declined sign tx" })).toBe(MSG.laceDeclined);
    expect(userMessage(new Error("[BrowserWallet] signTx failed", { cause: { code: 2, info: "User declined to sign" } }))).toBe(
      MSG.laceDeclined,
    );
  });

  it("an agent payment without fee money blames the agent key", () => {
    const err = wrapped("unknown", "x", new Error("UTxO Balance Insufficient"));
    expect(userMessage(err, { payer: "agent" })).toBe(MSG.agentFunds);
  });

  it("a network failure says so", () => {
    expect(userMessage(new TypeError("Failed to fetch"))).toBe(MSG.network);
  });

  it("an approval signed after its validity says the request expired, not 'rejected'", () => {
    const ledger = new Error(
      'Transaction submit failed: {"contents":{"contents":{"era":"ShelleyBasedEraConway","error":["ConwayUtxowFailure (UtxoFailure (OutsideValidityIntervalUTxO (ValidityInterval {invalidBefore = SJust (SlotNo 100), invalidHereafter = SJust (SlotNo 700)}) (SlotNo 900)))"]}}}',
    );
    expect(userMessage(ledger, { fallback: "No se pudo enviar el pago." })).toBe(MSG.requestExpired);
    expect(userMessage(wrapped("unknown", "The wallet rejected this payment.", ledger))).toBe(MSG.requestExpired);
  });

  it("an unrecognized plain error falls back to the given Spanish text", () => {
    expect(userMessage(new Error("weird internal thing"), { fallback: "No pudimos leer la red." })).toBe("No pudimos leer la red.");
  });

  it("a message already written for the person goes through, even wrapped", () => {
    const own = new UserFacingError("Tiene que quedar al menos un comercio.");
    expect(userMessage(own)).toBe(own.message);
    expect(userMessage(new Error("outer", { cause: own }))).toBe(own.message);
  });
});

describe("adminMessage: the real cause, not always the period cap (A4)", () => {
  const scriptFailure = wrapped("admin", "The factory limits rejected this change.", new Error("Script evaluation failed: Reward[2]"));

  it("a script refusal without a cap change does not talk about the cap", () => {
    expect(adminMessage(scriptFailure)).toBe(CLAUSE_TEXT.admin);
    expect(adminMessage(scriptFailure)).not.toMatch(/tope por período/);
  });

  it("the cap explanation only when the cap was changed while locked", () => {
    expect(adminMessage(scriptFailure, { capChangeWhileLocked: true })).toBe(MSG.capLocked);
  });

  it("a spent UTxO (a payment still settling) says to wait", () => {
    const err = wrapped("admin", "The factory limits rejected this change.", new Error("BadInputsUTxO"));
    expect(adminMessage(err, { capChangeWhileLocked: true })).toBe(MSG.spentInputs);
  });

  it("a network failure is not blamed on the factory", () => {
    const err = wrapped("admin", "The factory limits rejected this change.", new TypeError("Failed to fetch"));
    expect(adminMessage(err)).toBe(MSG.network);
  });

  it("the library's own limits get their Spanish line", () => {
    expect(adminMessage(new UlyssesError("admin", "At most 6 clauses: every payment runs all of them."))).toBe(MSG.tooManyClauses);
    expect(adminMessage(new UlyssesError("admin", "Closing is only allowed towards the recovery address.", new Error("x")))).toBe(
      MSG.closeOnlyRecovery,
    );
  });

  it("an unrecognized failure suggests retrying instead of blaming the cap", () => {
    const err = wrapped("admin", "The factory limits rejected this change.", new Error("something else"));
    expect(adminMessage(err)).toBe(MSG.networkRefusedChange);
  });
});

describe("the same messages in English", () => {
  afterEach(() => localStorage.setItem("ulysses.lang", "es"));

  it("follows the site language, for the tables and for the lookups", () => {
    localStorage.setItem("ulysses.lang", "en");
    expect(MSG.laceDeclined).toBe("You cancelled the signature in Lace.");
    expect(userMessage(new UlyssesError("merchant", "x"))).toBe("That merchant is not on the allowed merchants list.");
    expect(userMessage(new Error("weird internal thing"))).toBe("Something went wrong. Try again.");
    expect(chatErrorMessage(new Error("429 Too Many Requests"))).toMatch(/overloaded/);
  });

  it("an explicit language wins over the site's", () => {
    expect(userMessage(new UlyssesError("frozen", "x"), { lang: "en" })).toBe("The wallet is frozen.");
    expect(chatErrorMessage(new Error("boom"), "en")).toMatch(/Retry/);
  });
});

describe("chatErrorMessage", () => {
  it("a rate limit says the model is busy", () => {
    expect(chatErrorMessage(new Error("429 Too Many Requests"))).toMatch(/saturado/);
  });
  it("anything else is a generic Spanish retry", () => {
    expect(chatErrorMessage(new Error("Internal Server Error"))).toMatch(/Reintentá/);
  });
});

describe("withLaceTimeout", () => {
  afterEach(() => vi.useRealTimers());

  it("gives up with a Spanish message when Lace never answers", async () => {
    vi.useFakeTimers();
    const pending = withLaceTimeout(new Promise<never>(() => {}), 1_000);
    const check = expect(pending).rejects.toThrow(MSG.laceTimeout);
    await vi.advanceTimersByTimeAsync(1_001);
    await check;
  });

  it("passes the result through when Lace answers in time", async () => {
    await expect(withLaceTimeout(Promise.resolve("signed"), 1_000)).resolves.toBe("signed");
  });
});
