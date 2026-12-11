/**
 * Ulysses: every script of one wallet, derived from its deployment record.
 *
 * Pure: no network access. The same record always yields the same hashes, so a
 * frontend can show addresses and a reader can recompute any rule script from
 * its descriptor.
 */
import {
  applyParamsToScript,
  type Data,
  mConStr0,
  type PlutusScript,
  resolveScriptHash,
  serializePlutusScript,
  stringToHex,
} from "@meshsdk/core";
import {
  addressToData,
  type Credential,
  credentialToData,
  lovelaceSpendingLimitScript,
  lovelaceSpendingPeriodLimitScript,
  SETTINGS_TOKEN_NAME,
  settingsScript,
  smartWalletScript,
  spendingPeriodStateToData,
} from "@contracts-library/meshjs";

import { findValidator, getBlueprint } from "./blueprint.js";

export const ULYSSES_LIMITS_TOKEN_NAME = stringToHex("ulysses-limits");
export const ULYSSES_WALLET_TOKEN_NAME = stringToHex("ulysses-wallet");
export const LOVELACE_PER_ADA = 1_000_000;

/**
 * Most clauses a wallet may carry. Every payment runs every rule; measured on a
 * devnet (docs/costs.md), 15 fit under the 14 M memory limit of mainnet and
 * preprod. 12 keeps about 30 % headroom.
 */
export const MAX_CLAUSES = 12;

/** A UTxO reference. */
export type Ref = { txHash: string; outputIndex: number };

/**
 * The protocol's fee settings: a contracts-library Settings instance owned by
 * the Ulysses treasury, whose current value is `FeeConfig { bps, min_fee, address }`.
 */
export interface ProtocolDeployment {
  seed: Ref;
  authKeyHash: string;
  applyDelayMs: number;
  /** Snapshot of the fee, used to size the fee output (the chain enforces it). */
  fee: { bps: number; minLovelace: number; address: string };
}

/** The Settings script that holds the protocol fee. */
export function protocolFeeSettings(p: ProtocolDeployment, networkId: 0 | 1) {
  const auth: Credential = { kind: "key", hash: p.authKeyHash };
  const script = settingsScript({
    seedUtxo: p.seed,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: p.applyDelayMs,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
  const policy = scriptHash(script);
  return { script, policy, address: scriptAddress(script, networkId), unit: policy + SETTINGS_TOKEN_NAME };
}

/** The `FeeConfig` value stored in the protocol settings. */
export function feeConfigData(fee: ProtocolDeployment["fee"]): Data {
  return mConStr0([fee.bps, fee.minLovelace, addressToData(fee.address)]);
}

/** The fee owed for a payment, as `protocol_fee` computes it. */
export function feeFor(lovelace: bigint, fee: ProtocolDeployment["fee"]): bigint {
  const pct = (lovelace * BigInt(fee.bps)) / 10_000n;
  const min = BigInt(fee.minLovelace);
  return pct > min ? pct : min;
}

/** What the owner chooses when creating a wallet. */
export interface UlyssesConfig {
  /** Owner key hashes and how many must sign an admin action. */
  owners: string[];
  ownerThreshold: number;
  /** The agent's payment key hash (the only member of the wallet config). */
  agentKeyHash: string;
  /** Where the funds go when the wallet is closed. */
  recoveryAddress: string;
  /** The caps the owner may pick, in whole ADA per period. Largest = ceiling. */
  capMenuAda: number[];
  /** Length of a spending period in ms (one day in production). */
  intervalMs: number;
  /** Minimum ms between proposing and applying a change to the agent key. */
  applyDelayMs: number;
  /** The protocol fee, required by the factory limits when present. */
  protocol?: ProtocolDeployment;
  /** The approval thresholds the owner may pick, in whole ADA (default 5, 10, 20, 50). */
  bigPaymentMenuAda?: number[];
  /** The per-payment caps the owner may pick, in whole ADA (default 2, 5, 10, 20). */
  paymentCapMenuAda?: number[];
  /** The daily payment windows the owner may pick, in whole UTC hours (see DEFAULT_HOURS_MENU). */
  hoursMenu?: HoursWindow[];
  /** The most payments per period the owner may pick (default 5, 10, 30). */
  paymentCountMenu?: number[];
}

/**
 * A daily window of UTC time, `[fromHour, toHour)` in whole hours (0 to 23).
 * `toHour` below `fromHour` crosses midnight: 11 to 1 is 11:00 to 01:00 UTC.
 */
export interface HoursWindow {
  fromHour: number;
  toHour: number;
}

/** Merchant list instances per wallet: active, freeze, and one to switch lists. */
export const MERCHANT_SLOTS = [0, 1, 2] as const;
/** Per-merchant cap instances: active, and one to switch to new caps in one update. */
export const MERCHANT_CAP_SLOTS = [0, 1] as const;
export const DEFAULT_BIG_PAYMENT_MENU_ADA = [5, 10, 20, 50];
export const DEFAULT_PAYMENT_CAP_MENU_ADA = [2, 5, 10, 20];
/** Agent key expiry instances: active, and one to move to a new date in one update. */
export const EXPIRY_SLOTS = [0, 1] as const;
/** 12-21, 11-23 and 11-01 UTC: 9 to 18, 8 to 20 and 8 to 22 in Argentina (UTC-3). */
export const DEFAULT_HOURS_MENU: HoursWindow[] = [
  { fromHour: 12, toHour: 21 },
  { fromHour: 11, toHour: 23 },
  { fromHour: 11, toHour: 1 },
];
export const DEFAULT_PAYMENT_COUNT_MENU = [5, 10, 30];
const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** One merchant's budget per period, in whole ADA. */
export interface MerchantCap {
  merchant: string;
  ada: number;
}

/** A deployed wallet: its config plus the one-shot seeds that fix its hashes. */
export interface UlyssesDeployment extends UlyssesConfig {
  networkId: 0 | 1;
  settingsSeed: Ref;
  limitsSeed: Ref;
  walletSeed: Ref;
}

/** One clause of the wallet, as the app describes it. */
export type Rule =
  | { kind: "cap"; ada: number }
  /** `slot` is the instance (0, 1 or 2); the builders assign it when missing. */
  | { kind: "merchants"; merchants: string[]; slot?: number }
  | { kind: "bigPayment"; thresholdAda: number }
  /** No single payment may move more than `ada` (library `lovelace_spending_limit`). */
  | { kind: "paymentCap"; ada: number }
  /** Each merchant receives at most its `ada` per period (`merchant_cap`). */
  | { kind: "merchantCaps"; caps: MerchantCap[]; slot?: number }
  /** Payments only inside a daily UTC window (`payment_hours`), one of the factory menu. */
  | { kind: "hours"; fromHour: number; toHour: number }
  /** At most `max` payments per period (`payment_count`), one of the factory menu. */
  | { kind: "payCount"; max: number }
  /**
   * The agent can no longer pay from `untilMs` (POSIX ms) on (`agent_expiry`).
   * The date is the rule's own data; `slot` (0 or 1) works as for merchant caps.
   */
  | { kind: "expiry"; untilMs: number; slot?: number }
  | { kind: "fee" };

function v3(code: string): PlutusScript {
  return { code, version: "V3" };
}

export function scriptHash(script: PlutusScript): string {
  return resolveScriptHash(script.code, script.version);
}

export function scriptAddress(script: PlutusScript, networkId: 0 | 1): string {
  return serializePlutusScript(script, undefined, networkId).address;
}

function refToData(ref: Ref): Data {
  return mConStr0([ref.txHash, ref.outputIndex]);
}

/** Every script of a deployment, plus helpers for rule scripts. */
export function ulyssesScripts(d: UlyssesDeployment) {
  const bp = getBlueprint();
  const ownerAuth: Credential = { kind: "key", hash: d.owners[0]! };

  const settings = settingsScript({
    seedUtxo: d.settingsSeed,
    proposeAuth: ownerAuth,
    applyAuth: ownerAuth,
    applyDelay: d.applyDelayMs,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
  const settingsPolicy = scriptHash(settings);

  const limits = v3(
    applyParamsToScript(findValidator(bp, "ulysses_limits.mint"), [refToData(d.limitsSeed)], "Mesh"),
  );
  const limitsPolicy = scriptHash(limits);

  const admin = v3(
    applyParamsToScript(findValidator(bp, "ulysses_admin.withdraw"), [limitsPolicy], "Mesh"),
  );
  const adminHash = scriptHash(admin);

  const wallet = smartWalletScript({
    seedUtxo: d.walletSeed,
    settingsPolicy,
    settingsTokenName: SETTINGS_TOKEN_NAME,
    walletTokenName: ULYSSES_WALLET_TOKEN_NAME,
    admin: { kind: "script", hash: adminHash },
  });
  const walletHash = scriptHash(wallet);
  const walletCredential: Credential = { kind: "script", hash: walletHash };

  const capScript = (ada: number) =>
    lovelaceSpendingPeriodLimitScript({
      wallet: walletCredential,
      walletTokenName: ULYSSES_WALLET_TOKEN_NAME,
      interval: d.intervalMs,
      maxSpend: ada * LOVELACE_PER_ADA,
    });

  /**
   * The library's per-transaction bound is strict (outflow < bound), so a cap
   * of N ADA uses N ADA + 1 lovelace: a payment of exactly N still passes.
   */
  const paymentCapScript = (ada: number) =>
    lovelaceSpendingLimitScript({
      wallet: walletCredential,
      walletTokenName: ULYSSES_WALLET_TOKEN_NAME,
      bound: adaToLovelace(ada) + 1,
    });

  const merchantCapScript = (slot: number) =>
    v3(
      applyParamsToScript(
        findValidator(bp, "merchant_cap.withdraw"),
        [credentialToData(walletCredential), ULYSSES_WALLET_TOKEN_NAME, d.intervalMs, slot],
        "Mesh",
      ),
    );

  const merchantScript = (slot: number) =>
    v3(
      applyParamsToScript(
        findValidator(bp, "merchant_only.withdraw"),
        [credentialToData(walletCredential), ULYSSES_WALLET_TOKEN_NAME, slot],
        "Mesh",
      ),
    );

  /** Deposits need an owner (the wallet's only depositor rule). */
  const depositScript = v3(
    applyParamsToScript(
      findValidator(bp, "owner_deposit.withdraw"),
      [credentialToData(walletCredential), ULYSSES_WALLET_TOKEN_NAME, d.owners, d.ownerThreshold],
      "Mesh",
    ),
  );
  const depositHash = scriptHash(depositScript);

  const bigPaymentScript = (thresholdAda: number) =>
    v3(
      applyParamsToScript(
        findValidator(bp, "big_payment_approval.withdraw"),
        [
          credentialToData(walletCredential),
          ULYSSES_WALLET_TOKEN_NAME,
          thresholdAda * LOVELACE_PER_ADA,
          d.owners,
          d.ownerThreshold,
        ],
        "Mesh",
      ),
    );

  const hoursScript = (w: HoursWindow) => {
    if (!hoursWindowValid(w)) throw new Error(`Not a payment window: ${w.fromHour} to ${w.toHour} UTC`);
    return v3(
      applyParamsToScript(
        findValidator(bp, "payment_hours.withdraw"),
        [credentialToData(walletCredential), ULYSSES_WALLET_TOKEN_NAME, w.fromHour * HOUR_MS, w.toHour * HOUR_MS],
        "Mesh",
      ),
    );
  };

  const paymentCountScript = (max: number) => {
    if (!Number.isSafeInteger(max) || max <= 0) throw new Error(`Not a payment count: ${max}`);
    return v3(
      applyParamsToScript(
        findValidator(bp, "payment_count.withdraw"),
        [credentialToData(walletCredential), ULYSSES_WALLET_TOKEN_NAME, d.intervalMs, max],
        "Mesh",
      ),
    );
  };

  const expiryScript = (slot: number) =>
    v3(
      applyParamsToScript(
        findValidator(bp, "agent_expiry.withdraw"),
        [credentialToData(walletCredential), ULYSSES_WALLET_TOKEN_NAME, slot],
        "Mesh",
      ),
    );

  const feePolicy = d.protocol ? protocolFeeSettings(d.protocol, d.networkId).policy : null;
  const feeScript = () => {
    if (!feePolicy) throw new Error("This deployment has no protocol fee");
    return v3(
      applyParamsToScript(
        findValidator(bp, "protocol_fee.withdraw"),
        [credentialToData(walletCredential), ULYSSES_WALLET_TOKEN_NAME, feePolicy, SETTINGS_TOKEN_NAME],
        "Mesh",
      ),
    );
  };

  const ruleScript = (rule: Rule): PlutusScript => {
    switch (rule.kind) {
      case "cap":
        return capScript(rule.ada);
      case "merchants":
        if (rule.slot === undefined) throw new Error("Merchant rule without a slot: use assignSlots");
        return merchantScript(rule.slot);
      case "bigPayment":
        return bigPaymentScript(rule.thresholdAda);
      case "paymentCap":
        return paymentCapScript(rule.ada);
      case "merchantCaps":
        if (rule.slot === undefined) throw new Error("Merchant cap rule without a slot: use assignSlots");
        return merchantCapScript(rule.slot);
      case "hours":
        return hoursScript(rule);
      case "payCount":
        return paymentCountScript(rule.max);
      case "expiry":
        if (rule.slot === undefined) throw new Error("Expiry rule without a slot: use assignSlots");
        return expiryScript(rule.slot);
      case "fee":
        return feeScript();
    }
  };

  const capMenu = d.capMenuAda.map((ada) => ({ ada, hash: scriptHash(capScript(ada)) }));
  const bigPaymentMenu = (d.bigPaymentMenuAda ?? DEFAULT_BIG_PAYMENT_MENU_ADA).map((ada) => ({
    ada,
    hash: scriptHash(bigPaymentScript(ada)),
  }));
  const merchantSlots = MERCHANT_SLOTS.map((slot) => ({ slot, hash: scriptHash(merchantScript(slot)) }));
  const paymentCapMenu = (d.paymentCapMenuAda ?? DEFAULT_PAYMENT_CAP_MENU_ADA).map((ada) => ({
    ada,
    hash: scriptHash(paymentCapScript(ada)),
  }));
  const merchantCapSlots = MERCHANT_CAP_SLOTS.map((slot) => ({ slot, hash: scriptHash(merchantCapScript(slot)) }));
  const hoursMenu = (d.hoursMenu ?? DEFAULT_HOURS_MENU).map((w) => ({
    fromHour: w.fromHour,
    toHour: w.toHour,
    hash: scriptHash(hoursScript(w)),
  }));
  const paymentCountMenu = (d.paymentCountMenu ?? DEFAULT_PAYMENT_COUNT_MENU).map((max) => ({
    max,
    hash: scriptHash(paymentCountScript(max)),
  }));
  const expirySlots = EXPIRY_SLOTS.map((slot) => ({ slot, hash: scriptHash(expiryScript(slot)) }));
  const feeHash = feePolicy ? scriptHash(feeScript()) : null;

  /** The `UlyssesLimits` datum stored by `ulysses_limits`. */
  const limitsDatum: Data = mConStr0([
    d.owners,
    d.ownerThreshold,
    walletHash,
    ULYSSES_WALLET_TOKEN_NAME,
    capMenu.map((c) => c.hash),
    [...(feeHash ? [feeHash] : []), depositHash],
    [
      ...merchantSlots.map((m) => m.hash),
      ...bigPaymentMenu.map((b) => b.hash),
      ...paymentCapMenu.map((c) => c.hash),
      ...merchantCapSlots.map((m) => m.hash),
      ...hoursMenu.map((h) => h.hash),
      ...paymentCountMenu.map((c) => c.hash),
      ...expirySlots.map((e) => e.hash),
    ],
    addressToData(d.recoveryAddress),
    // What the agent may add on its own: an empty merchant slot (a freeze).
    merchantSlots.map((m) => m.hash),
    settingsPolicy,
    SETTINGS_TOKEN_NAME,
  ]);

  return {
    settings,
    settingsPolicy,
    settingsAddress: scriptAddress(settings, d.networkId),
    limits,
    limitsPolicy,
    limitsAddress: scriptAddress(limits, d.networkId),
    limitsUnit: limitsPolicy + ULYSSES_LIMITS_TOKEN_NAME,
    limitsDatum,
    admin,
    adminHash,
    wallet,
    walletHash,
    walletAddress: scriptAddress(wallet, d.networkId),
    walletUnit: walletHash + ULYSSES_WALLET_TOKEN_NAME,
    capMenu,
    bigPaymentMenu,
    merchantSlots,
    merchantScript,
    paymentCapMenu,
    merchantCapSlots,
    paymentCapScript,
    merchantCapScript,
    hoursMenu,
    hoursScript,
    paymentCountMenu,
    paymentCountScript,
    expirySlots,
    expiryScript,
    feeHash,
    depositScript,
    depositHash,
    ruleScript,
    ruleHash: (rule: Rule) => scriptHash(ruleScript(rule)),
    /** Rules every wallet of this deployment must keep. */
    requiredRules: (feePolicy ? [{ kind: "fee" }] : []) as Rule[],
  };
}

export type UlyssesScripts = ReturnType<typeof ulyssesScripts>;

/** The initial `Data` a rule stores in the wallet datum when it is added. */
export function initialRuleData(rule: Rule): Data {
  if (rule.kind === "cap") return spendingPeriodStateToData({ period: 0, accSpend: 0 });
  if (rule.kind === "merchants") return rule.merchants.map((m) => addressToData(m));
  if (rule.kind === "merchantCaps") {
    return merchantCapsData(0, rule.caps.map((c) => ({ merchant: c.merchant, maxLovelace: adaToLovelace(c.ada), spent: 0 })));
  }
  if (rule.kind === "payCount") return paymentCountData(0, 0);
  if (rule.kind === "expiry") return expiryData(rule.untilMs);
  return 0;
}

/** A window `payment_hours` accepts: whole hours 0 to 23, not empty. */
export function hoursWindowValid(w: HoursWindow): boolean {
  const hour = (h: number) => Number.isInteger(h) && h >= 0 && h < 24;
  return hour(w.fromHour) && hour(w.toHour) && w.fromHour !== w.toHour;
}

/**
 * The opening of a daily window that contains `time`, or null when `time` is
 * in the closed hours. Same arithmetic as `payment_hours.inside_hours`.
 */
export function hoursOpening(w: HoursWindow, time: number): { opens: number; closes: number } | null {
  const opensMs = w.fromHour * HOUR_MS;
  const length = (((w.toHour - w.fromHour) * HOUR_MS) % DAY_MS + DAY_MS) % DAY_MS;
  const opens = Math.floor((time - opensMs) / DAY_MS) * DAY_MS + opensMs;
  const closes = opens + length;
  return time >= opens && time < closes ? { opens, closes } : null;
}

/** The `PaymentCountState` a `payment_count` rule stores: the period end and the payments in it. */
export function paymentCountData(period: number, count: number): Data {
  if (!Number.isSafeInteger(period) || !Number.isSafeInteger(count)) throw new Error("Payment count is whole numbers");
  return mConStr0([period, count]);
}

/** The data of an `agent_expiry` rule: the date itself, whole POSIX milliseconds. */
export function expiryData(untilMs: number): Data {
  if (!Number.isSafeInteger(untilMs) || untilMs <= 0) throw new Error("The expiry is a positive whole POSIX time in ms");
  return untilMs;
}

/** Whole lovelace from an ADA amount, rounded explicitly: a float must never reach a datum. */
export function adaToLovelace(ada: number): number {
  return Math.round(ada * LOVELACE_PER_ADA);
}

/**
 * The `MerchantCapsState` a `merchant_cap` rule stores: the period end and each
 * merchant's maximum and what it received, all in whole lovelace (the chain
 * requires a kept rule's data byte for byte).
 */
export function merchantCapsData(
  period: number,
  caps: { merchant: string; maxLovelace: number; spent: number }[],
): Data {
  for (const c of caps) {
    if (!Number.isSafeInteger(c.maxLovelace) || !Number.isSafeInteger(c.spent)) {
      throw new Error("Merchant caps are whole lovelace");
    }
  }
  return mConStr0([period, caps.map((c) => mConStr0([addressToData(c.merchant), c.maxLovelace, c.spent]))]);
}

/**
 * Give every merchant rule in `to` a slot: the slot of an identical list in
 * `from` (kept), else a slot no other rule uses. Changing the list of a slot in
 * place is not possible (the library keeps a kept rule's data unchanged), so a
 * new list goes to another slot and the old one is removed in the same update.
 */
export function assignSlots(from: Rule[], to: Rule[]): Rule[] {
  const merchants = assignSlotsOf("merchants", MERCHANT_SLOTS, from, to);
  const caps = assignSlotsOf("merchantCaps", MERCHANT_CAP_SLOTS, from, merchants);
  return assignSlotsOf("expiry", EXPIRY_SLOTS, from, caps);
}

type Slotted = Extract<Rule, { slot?: number }>;

function assignSlotsOf(
  kind: Slotted["kind"],
  slots: readonly number[],
  from: Rule[],
  to: Rule[],
): Rule[] {
  const body = (r: Slotted) => (r.kind === "merchants" ? r.merchants : r.kind === "merchantCaps" ? r.caps : r.untilMs);
  const key = (r: Rule) => (r.kind === kind ? JSON.stringify(body(r as Slotted)) : "");
  const used = new Set<number>();
  const kept = new Map<string, number>();
  for (const r of from) if (r.kind === kind && r.slot !== undefined) kept.set(key(r), r.slot);
  const out = to.map((r) => {
    if (r.kind !== kind) return r;
    const slot = r.slot ?? kept.get(key(r));
    if (slot !== undefined) used.add(slot);
    return slot === undefined ? r : { ...r, slot };
  });
  // Slots still held by rules of `from` that leave in this update are free only
  // after it, so avoid them too: a removed and a new rule never share a hash.
  for (const r of from) if (r.kind === kind && r.slot !== undefined) used.add(r.slot);
  return out.map((r) => {
    if (r.kind !== kind || r.slot !== undefined) return r;
    const free = slots.find((s) => !used.has(s));
    if (free === undefined) throw new Error(`No free ${kind} slot: remove one of those rules first`);
    used.add(free);
    return { ...r, slot: free };
  });
}
