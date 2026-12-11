import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { adaToLovelace, assignSlots, feeFor, merchantCapsData, type UlyssesDeployment, ulyssesScripts } from "./scripts.js";
import {
  clauseFromFailure,
  payValidity,
  periodEnd,
  precheckPayment,
  registeredHashesIn,
  registrationPlan,
  type WalletState,
} from "./wallet.js";

const addr = (n: number) =>
  // Any valid preprod key address works for hashing; these only differ in the key.
  [
    "addr_test1qzt8my4jz5c4ln0k02fka0gjefn6ugr3kfepsdtq62nwgmwtn8z5cy56x5kq2apdd5vvlqczcg9g7a4l4xt57s96lv0smckl24",
    "addr_test1qzkssgdmmp9n63tp2f8mrs9kwzmw0q2fwg90xrhxacpurc3ghs4nt57y3r23kwx8hkkwlhumhucls5vw8hahxvmq0w5sgu2q9k",
  ][n]!;

const deployment: UlyssesDeployment = {
  owners: ["33".repeat(28)],
  ownerThreshold: 1,
  agentKeyHash: "44".repeat(28),
  recoveryAddress: addr(0),
  capMenuAda: [5, 10, 20],
  intervalMs: 3_600_000,
  applyDelayMs: 60_000,
  networkId: 0,
  settingsSeed: { txHash: "aa".repeat(32), outputIndex: 0 },
  limitsSeed: { txHash: "bb".repeat(32), outputIndex: 0 },
  walletSeed: { txHash: "cc".repeat(32), outputIndex: 1 },
};

const state = (over: Partial<WalletState> = {}): WalletState => ({
  lovelace: 100_000_000n,
  cap: { lovelace: 20_000_000n, spentThisPeriod: 5_000_000n, periodEnd: 0 },
  merchants: [addr(1)],
  frozen: false,
  bigPaymentThreshold: 10_000_000n,
  paymentCap: null,
  merchantCaps: [],
  rules: [],
  ...over,
});

describe("ulysses scripts", () => {
  it.runIf(hasBundledBlueprint())("derives the same hashes from the same deployment", () => {
    const a = ulyssesScripts(deployment);
    const b = ulyssesScripts(deployment);
    expect(a.walletHash).toBe(b.walletHash);
    expect(a.capMenu.map((c) => c.hash)).toEqual(b.capMenu.map((c) => c.hash));
    expect(new Set(a.capMenu.map((c) => c.hash)).size).toBe(3);
  });

  it.runIf(hasBundledBlueprint())("gives each merchant slot its own hash, whatever the list", () => {
    const s = ulyssesScripts(deployment);
    const a = s.ruleHash({ kind: "merchants", merchants: [addr(1)], slot: 0 });
    const b = s.ruleHash({ kind: "merchants", merchants: [], slot: 0 });
    const c = s.ruleHash({ kind: "merchants", merchants: [], slot: 1 });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("assigns merchant slots: keeps an identical list, moves a new list to a free slot", () => {
    const from = [
      { kind: "cap", ada: 20 } as const,
      { kind: "merchants", merchants: [addr(1)], slot: 0 } as const,
    ];
    const freeze = assignSlots(from, [...from, { kind: "merchants", merchants: [] }]);
    expect(freeze[2]).toMatchObject({ slot: 1 });
    const change = assignSlots(from, [from[0], { kind: "merchants", merchants: [addr(0)] }]);
    expect(change[1]).toMatchObject({ slot: 1 });
    const same = assignSlots(from, [from[0], { kind: "merchants", merchants: [addr(1)] }]);
    expect(same[1]).toMatchObject({ slot: 0 });
  });

  it.runIf(hasBundledBlueprint())("changes the wallet when the seed changes", () => {
    const other = { ...deployment, walletSeed: { ...deployment.walletSeed, outputIndex: 2 } };
    expect(ulyssesScripts(other).walletHash).not.toBe(ulyssesScripts(deployment).walletHash);
  });
});

describe("per-payment and per-merchant caps", () => {
  it.runIf(hasBundledBlueprint())("put both menus in the factory rule menu, one hash per value and slot", () => {
    const s = ulyssesScripts({ ...deployment, paymentCapMenuAda: [2, 5] });
    expect(s.paymentCapMenu.map((c) => c.ada)).toEqual([2, 5]);
    expect(new Set(s.paymentCapMenu.map((c) => c.hash)).size).toBe(2);
    expect(s.merchantCapSlots.map((m) => m.slot)).toEqual([0, 1]);
    expect(s.merchantCapSlots[0]!.hash).not.toBe(s.merchantCapSlots[1]!.hash);
    // The merchant cap's hash depends on its slot, not on the caps it holds.
    const a = s.ruleHash({ kind: "merchantCaps", caps: [{ merchant: addr(1), ada: 5 }], slot: 0 });
    const b = s.ruleHash({ kind: "merchantCaps", caps: [], slot: 0 });
    expect(a).toBe(b);
    expect(s.ruleHash({ kind: "paymentCap", ada: 5 })).toBe(s.paymentCapMenu[1]!.hash);
  });

  it("assigns merchant cap slots apart from merchant list slots", () => {
    const from = assignSlots([], [
      { kind: "merchants", merchants: [addr(1)] },
      { kind: "merchantCaps", caps: [{ merchant: addr(1), ada: 5 }] },
    ]);
    expect(from.map((r) => ("slot" in r ? r.slot : undefined))).toEqual([0, 0]);
    // New caps go to the other slot; identical caps keep theirs.
    const changed = assignSlots(from, [from[0]!, { kind: "merchantCaps", caps: [{ merchant: addr(1), ada: 9 }] }]);
    expect(changed[1]).toMatchObject({ kind: "merchantCaps", slot: 1 });
    const same = assignSlots(from, [from[0]!, { kind: "merchantCaps", caps: [{ merchant: addr(1), ada: 5 }] }]);
    expect(same[1]).toMatchObject({ kind: "merchantCaps", slot: 0 });
  });

  it("precheck: over the per-payment cap", () => {
    expect(
      precheckPayment(state({ paymentCap: 4_000_000n }), { to: addr(1), lovelace: 5_000_000n, agentAddress: addr(0) }),
    ).toBe("paymentCap");
    expect(
      precheckPayment(state({ paymentCap: 5_000_000n }), { to: addr(1), lovelace: 5_000_000n, agentAddress: addr(0) }),
    ).toBeNull();
  });

  it("precheck: over the merchant's budget for the period", () => {
    const caps = [{ merchant: addr(1), lovelace: 6_000_000n, spentThisPeriod: 3_000_000n }];
    expect(
      precheckPayment(state({ merchantCaps: caps }), { to: addr(1), lovelace: 4_000_000n, agentAddress: addr(0) }),
    ).toBe("merchantCap");
    expect(
      precheckPayment(state({ merchantCaps: caps }), { to: addr(1), lovelace: 3_000_000n, agentAddress: addr(0) }),
    ).toBeNull();
  });

  it("names both rules from the evaluator's error", () => {
    const rules = [
      { hash: "01", rule: { kind: "paymentCap", ada: 5 } as const },
      { hash: "02", rule: { kind: "merchantCaps", caps: [], slot: 0 } as const },
    ];
    const fail = (i: number) => `Script failed: Reward[${i}]`;
    expect(clauseFromFailure(fail(0), rules, { to: addr(1) })).toBe("paymentCap");
    expect(clauseFromFailure(fail(1), rules, { to: addr(1) })).toBe("merchantCap");
  });
});

describe("review fixes", () => {
  const hash = "ab".repeat(28);

  it("re-registers only the credentials somebody registered ahead of time", () => {
    expect(registrationPlan(hash)).toEqual(["register"]);
    expect(registrationPlan(hash, ["cd".repeat(28)])).toEqual(["register"]);
    expect(registrationPlan(hash, [hash])).toEqual(["deregister", "register"]);
  });

  it("reads the registered script hash from the ledger's refusal", () => {
    const err = new Error("submit failed", {
      cause: new Error(`ConwayCertsFailure (CertFailure (DelegFailure (StakeKeyRegisteredDELEG (ScriptHashObj (ScriptHash "${hash.toUpperCase()}")))))`),
    });
    expect(registeredHashesIn(err)).toEqual([hash]);
    expect(registeredHashesIn(new Error("ValueNotConservedUTxO"))).toEqual([]);
  });

  it("keeps merchant caps and the per-payment bound in whole lovelace", () => {
    expect(adaToLovelace(0.1)).toBe(100_000);
    expect(adaToLovelace(2.3)).toBe(2_300_000);
    expect(() => merchantCapsData(0, [{ merchant: addr(1), maxLovelace: 2_300_000.0000000005, spent: 0 }])).toThrow();
    expect(() => merchantCapsData(0, [{ merchant: addr(1), maxLovelace: 2_300_000, spent: 0 }])).not.toThrow();
  });

  it("never starts a payment's validity before the current period", () => {
    const hour = 3_600_000;
    const start = 10 * hour;
    // Thirty seconds into the period: backdating 60 s would land in the previous one.
    const early = payValidity(start + 30_000, hour, 600_000);
    expect(early.from).toBe(start);
    expect(early.until).toBeGreaterThan(start + 30_000);
    expect(periodEnd(early.from, hour)).toBe(start + hour);
    // Mid-period: the usual 60 s backdate, ending before the period does.
    const mid = payValidity(start + 1_800_000, hour, 600_000);
    expect(mid.from).toBe(start + 1_740_000);
    expect(mid.until).toBe(start + 2_340_000);
    const late = payValidity(start + hour - 5_000, hour, 600_000);
    expect(late.until).toBe(start + hour - 1_000);
  });
});

describe("protocol fee", () => {
  const fee = { bps: 30, minLovelace: 1_000_000, address: addr(0) };
  it("charges the minimum on small payments", () => {
    expect(feeFor(5_000_000n, fee)).toBe(1_000_000n);
  });
  it("charges 0.3 % on large payments", () => {
    expect(feeFor(1_000_000_000n, fee)).toBe(3_000_000n);
  });
});

describe("periods", () => {
  it("ends on the next multiple of the interval", () => {
    expect(periodEnd(3_600_000, 3_600_000)).toBe(7_200_000);
    expect(periodEnd(3_599_999, 3_600_000)).toBe(3_600_000);
  });
});

describe("precheckPayment names the clause that will stop a payment", () => {
  const agentAddress = addr(0);
  it("accepts a payment within the rules", () => {
    expect(precheckPayment(state(), { to: addr(1), lovelace: 5_000_000n, agentAddress })).toBeNull();
  });
  it("frozen", () => {
    expect(precheckPayment(state({ frozen: true }), { to: addr(1), lovelace: 1_000_000n, agentAddress })).toBe("frozen");
  });
  it("self payment", () => {
    expect(precheckPayment(state({ merchants: [addr(0)] }), { to: addr(0), lovelace: 1_000_000n, agentAddress })).toBe("self");
  });
  it("unlisted merchant", () => {
    expect(precheckPayment(state({ merchants: [] }), { to: addr(1), lovelace: 1_000_000n, agentAddress })).toBe("merchant");
  });
  it("over the cap", () => {
    expect(precheckPayment(state(), { to: addr(1), lovelace: 16_000_000n, agentAddress })).toBe("cap");
  });
  it("big payment without approval", () => {
    expect(precheckPayment(state({ cap: null }), { to: addr(1), lovelace: 15_000_000n, agentAddress })).toBe("approval");
    expect(
      precheckPayment(state({ cap: null }), { to: addr(1), lovelace: 15_000_000n, agentAddress, ownerSigned: true }),
    ).toBeNull();
  });
});

describe("clauseFromFailure names the rule from the evaluator's error", () => {
  // Hashes sorted: aa < bb < cc < dd, so Reward[i] is the i-th of them.
  const rules = [
    { hash: "cc", rule: { kind: "merchants", merchants: [addr(1)] } as const },
    { hash: "aa", rule: { kind: "cap", ada: 20 } as const },
    { hash: "dd", rule: { kind: "bigPayment", thresholdAda: 10 } as const },
    { hash: "bb", rule: { kind: "merchants", merchants: [] } as const },
  ];
  const fail = (i: number) => `withdrawal: script evaluation failed: Reward[${i}] failed: Error evaluated`;
  it("cap", () => expect(clauseFromFailure(fail(0), rules, { to: addr(1) })).toBe("cap"));
  it("frozen", () => expect(clauseFromFailure(fail(1), rules, { to: addr(1) })).toBe("frozen"));
  it("merchant", () => expect(clauseFromFailure(fail(2), rules, { to: addr(1) })).toBe("merchant"));
  it("self", () => expect(clauseFromFailure(fail(2), rules, { to: addr(0), agentAddress: addr(0) })).toBe("self"));
  it("approval", () => expect(clauseFromFailure(fail(3), rules, { to: addr(1) })).toBe("approval"));
  it("unknown without an index", () => expect(clauseFromFailure("boom", rules, { to: addr(1) })).toBe("unknown"));
});
