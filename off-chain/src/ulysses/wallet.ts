/**
 * Ulysses: read a wallet and build its transactions.
 *
 * Every builder returns an UNSIGNED `BuiltTx` from a Mesh `TxBuilder`. The
 * payer signs it (`await built.sign()`, `await built.submit()`), or a frontend
 * hands `built.tx` to Lace. Scripts are evaluated while building, so a
 * transaction the rules reject throws here, before anything is submitted.
 */
import {
  type Asset,
  type BuiltTx,
  type Data,
  deserializeAddress,
  deserializeDatum,
  serializeAddressObj,
  certificate,
  guard,
  mConStr0,
  mint,
  type PlutusScript,
  spend,
  withdrawal,
  type IFetcher,
  type ISubmitter,
  type NetworkInput,
  output,
  referenceInput,
  TxBuilder,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";
import {
  slotStart,
  spendingPeriodStateToData,
  walletBurnRedeemer,
  walletCloseRedeemer,
  type WalletDatum,
  walletDatumToData,
  walletDepositRedeemer,
  walletSpendRedeemer,
  walletUpdatePermissionsRedeemer,
} from "@contracts-library/meshjs";

import {
  feeFor,
  assignSlots,
  initialRuleData,
  ULYSSES_WALLET_TOKEN_NAME,
  protocolFeeSettings,
  type UlyssesDeployment,
  type UlyssesScripts,
  ulyssesScripts,
  LOVELACE_PER_ADA,
  MAX_CLAUSES,
  MERCHANT_SLOTS,
  type Rule,
  scriptHash,
  merchantCapsData,
  adaToLovelace,
  expiryData,
  hoursOpening,
  type HoursWindow,
  paymentCountData,
} from "./scripts.js";
import { referenceScripts, type ScriptSource, source } from "./refs.js";
import { type ChainSync, type PaymentChain, utxoRef } from "./chain.js";

export type UlyssesProvider = IFetcher & ISubmitter;

export interface UlyssesContext {
  provider: UlyssesProvider;
  network: NetworkInput;
  deployment: UlyssesDeployment;
  /**
   * Payments this process submitted that the chain does not show yet (#40).
   * With it, reads and builds start from the newest of them, not the chain.
   */
  chain?: PaymentChain;
}

/** How far back a transaction's validity starts, so the node accepts it now. */
const VALIDITY_BACKDATE_MS = 60_000;
/**
 * How long a payment stays valid by default. On public networks the slot clock
 * is known hours ahead, so 10 minutes leaves room for an LLM round trip and a
 * wallet prompt. A fresh devnet only knows a few minutes ahead (a custom
 * network object), so there it stays short.
 */
const VALIDITY_WINDOW_MS = 10 * 60_000;
const DEVNET_VALIDITY_WINDOW_MS = 2 * 60_000;

// ------------------------------------------------------------------ reading

type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  int?: number | bigint;
  bytes?: string;
  map?: { k: PlutusJson; v: PlutusJson }[];
  list?: PlutusJson[];
};

/** A rule as it sits in the wallet datum: its hash and its data, decoded. */
export interface ChainRule {
  hash: string;
  cap?: { period: number; accSpend: number };
  /** A merchant rule's list, as bech32 addresses. */
  merchants?: string[];
  /** A per-merchant cap rule's state: period end and, per merchant, max and received (lovelace). */
  merchantCaps?: { period: number; caps: { merchant: string; max: number; spent: number }[] };
  /** A payment count rule's state: period end and payments made in it. */
  payCount?: { period: number; count: number };
  /** Data that is a bare integer: an expiry date, or 0 for a stateless rule. */
  int?: number;
}

function decodeWalletDatum(cbor: string, networkId: 0 | 1): ChainRule[] {
  const json = deserializeDatum<PlutusJson>(cbor);
  const spenders = json.fields?.[0]?.map ?? [];
  return spenders.map(({ k, v }) => {
    const hash = k.bytes ?? "";
    if (v.list) {
      return { hash, merchants: v.list.map((a) => serializeAddressObj(a as never, networkId)) };
    }
    if (v.int !== undefined) return { hash, int: Number(v.int) };
    const twoFields = Number(v.constructor) === 0 && v.fields?.length === 2;
    if (twoFields && v.fields![1]!.list) {
      return {
        hash,
        merchantCaps: {
          period: Number(v.fields![0]!.int),
          caps: v.fields![1]!.list.map((c) => ({
            merchant: serializeAddressObj(c.fields![0] as never, networkId),
            max: Number(c.fields![1]!.int),
            spent: Number(c.fields![2]!.int),
          })),
        },
      };
    }
    return twoFields && v.fields![1]!.int !== undefined
      ? { hash, cap: { period: Number(v.fields![0]!.int), accSpend: Number(v.fields![1]!.int) } }
      : { hash };
  });
}

/**
 * The wallet's rules, recovered from the chain alone: every hash must be one of
 * the factory menus (the contract enforces it), and a merchant list is the
 * rule's own data.
 */
function rulesFromChain(s: UlyssesScripts, onChain: ChainRule[]): (ChainRule & { rule: Rule | null })[] {
  return onChain.map((r) => {
    const cap = s.capMenu.find((c) => c.hash === r.hash);
    const big = s.bigPaymentMenu.find((b) => b.hash === r.hash);
    const slot = s.merchantSlots.find((m) => m.hash === r.hash);
    const perPayment = s.paymentCapMenu.find((c) => c.hash === r.hash);
    const capSlot = s.merchantCapSlots.find((m) => m.hash === r.hash);
    // The newer clauses first: a payment count's data has the shape of a cap's.
    const hours = s.hoursMenu.find((h) => h.hash === r.hash);
    if (hours) return { ...r, rule: { kind: "hours", fromHour: hours.fromHour, toHour: hours.toHour } };
    const count = s.paymentCountMenu.find((c) => c.hash === r.hash);
    if (count) {
      const { cap: state, ...rest } = r;
      return { ...rest, payCount: state && { period: state.period, count: state.accSpend }, rule: { kind: "payCount", max: count.max } };
    }
    const expiry = s.expirySlots.find((e) => e.hash === r.hash);
    if (expiry) return { ...r, rule: { kind: "expiry", untilMs: r.int ?? 0, slot: expiry.slot } };
    const rule: Rule | null = cap
      ? { kind: "cap", ada: cap.ada }
      : big
        ? { kind: "bigPayment", thresholdAda: big.ada }
        : slot
          ? { kind: "merchants", merchants: r.merchants ?? [], slot: slot.slot }
          : perPayment
            ? { kind: "paymentCap", ada: perPayment.ada }
            : capSlot
              ? {
                  kind: "merchantCaps",
                  caps: (r.merchantCaps?.caps ?? []).map((c) => ({ merchant: c.merchant, ada: c.max / LOVELACE_PER_ADA })),
                  slot: capSlot.slot,
                }
              : r.hash === s.feeHash
                ? { kind: "fee" }
                : null;
    return { ...r, rule };
  });
}

/**
 * Some indexers (Yaci Store) report a dataHash that does not match an inline
 * datum. With an inline datum the hash is redundant, so drop it.
 */
export function cleanUtxo(u: UTxO): UTxO {
  return u.output.plutusData ? { ...u, output: { ...u.output, dataHash: undefined } } : u;
}

async function findUnit(provider: IFetcher, address: string, unit: string): Promise<UTxO | undefined> {
  const utxos = await provider.fetchAddressUTxOs(address, unit);
  const found = utxos.find((u) => u.output.amount.some((a) => a.unit === unit && a.quantity === "1"));
  return found && cleanUtxo(found);
}

export async function walletUtxo(ctx: UlyssesContext, s = ulyssesScripts(ctx.deployment)): Promise<UTxO> {
  const tip = ctx.chain?.tip();
  if (tip) return tip;
  const utxo = await findUnit(ctx.provider, s.walletAddress, s.walletUnit);
  if (!utxo) throw new UlyssesError("closed", "The wallet is closed or not created yet.");
  return utxo;
}

/**
 * Reconcile `ctx.chain` with the wallet UTxO the chain shows now (read past
 * the chain's tip). Call it before building, after clearing cached reads.
 */
export async function syncChain(ctx: UlyssesContext, now = Date.now()): Promise<ChainSync> {
  if (!ctx.chain?.size) return { status: "empty" };
  const s = ulyssesScripts(ctx.deployment);
  const onChain = await findUnit(ctx.provider, s.walletAddress, s.walletUnit);
  return ctx.chain.reconcile(onChain ? utxoRef(onChain) : null, now);
}

async function limitsUtxo(ctx: UlyssesContext, s: UlyssesScripts): Promise<UTxO> {
  const utxo = await findUnit(ctx.provider, s.limitsAddress, s.limitsUnit);
  if (!utxo) throw new UlyssesError("unknown", "Factory limits UTxO not found.");
  return utxo;
}

async function settingsUtxo(ctx: UlyssesContext, s: UlyssesScripts): Promise<UTxO> {
  const utxos = await ctx.provider.fetchAddressUTxOs(s.settingsAddress, s.settingsPolicy + "73657474696e6773");
  const utxo = utxos.find((u) => u.output.plutusData !== undefined);
  if (!utxo) throw new UlyssesError("unknown", "Wallet settings UTxO not found.");
  return cleanUtxo(utxo);
}

function lovelaceOf(amount: Asset[]): bigint {
  return BigInt(amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");
}

/**
 * The validity range of a payment: from a little before `now` (so the node
 * accepts it at once) but never before the current period starts, and ending
 * inside that period. Backdating across a period boundary would put the range
 * in the previous period, whose end has already passed: every payment in the
 * first minute of a period would fail.
 */
export function payValidity(now: number, intervalMs: number, windowMs: number): { from: number; until: number } {
  const start = periodEnd(now, intervalMs) - intervalMs;
  const from = Math.max(now - VALIDITY_BACKDATE_MS, start);
  return { from, until: Math.min(from + windowMs, start + intervalMs - 1_000) };
}

/** How long before an expiry, or the close of a payment window, the last payment can start. */
const PAY_MARGIN_MS = 10_000;

/**
 * Narrow a payment's validity range to the clauses that bound it in time: it
 * starts no earlier than the opening of every payment window it is in, and ends
 * a second before their close and before the agent key expiry. A bound is only
 * applied when the range stays non-empty: a payment outside the hours or after
 * the expiry is left to the chain, which names the clause that refuses it.
 */
export function clauseValidity(
  range: { from: number; until: number },
  rules: Rule[],
  now: number,
): { from: number; until: number } {
  let { from, until } = range;
  for (const rule of rules) {
    if (rule.kind === "hours") {
      const opening = hoursOpening(rule, now);
      if (opening && opening.closes - 1_000 > Math.max(from, opening.opens)) {
        from = Math.max(from, opening.opens);
        until = Math.min(until, opening.closes - 1_000);
      }
    }
    if (rule.kind === "expiry" && rule.untilMs - 1_000 > from) until = Math.min(until, rule.untilMs - 1_000);
  }
  return { from, until };
}

/** End of the spending period that contains `time`. */
export function periodEnd(time: number, intervalMs: number): number {
  return (Math.floor(time / intervalMs) + 1) * intervalMs;
}

export interface WalletState {
  lovelace: bigint;
  /** The tightest cap in force and what it has spent in the current period. */
  cap: { lovelace: bigint; spentThisPeriod: bigint; periodEnd: number } | null;
  merchants: string[];
  frozen: boolean;
  bigPaymentThreshold: bigint | null;
  /** The tightest per-payment cap in force, if any. */
  paymentCap: bigint | null;
  /** Per-merchant budgets in force and what each merchant received this period. */
  merchantCaps: { merchant: string; lovelace: bigint; spentThisPeriod: bigint }[];
  /** Daily UTC windows in force: a payment must be inside every one of them. */
  hours: HoursWindow[];
  /** The tightest payment count in force: its maximum and the payments made this period. */
  payCount: { max: number; countThisPeriod: number } | null;
  /** The earliest agent key expiry in force (POSIX ms), if any. */
  expiresAt: number | null;
  /** Every rule on chain, matched to its descriptor when it is one of `rules`. */
  rules: (ChainRule & { rule: Rule | null })[];
}

/**
 * Read the wallet and its rules from the chain. The second argument is kept for
 * compatibility and ignored: the chain is the only source of the rules.
 */
export async function readWallet(
  ctx: UlyssesContext,
  _rules?: Rule[],
  now = Date.now(),
): Promise<WalletState> {
  const s = ulyssesScripts(ctx.deployment);
  const utxo = await walletUtxo(ctx, s);
  const matched = rulesFromChain(s, decodeWalletDatum(utxo.output.plutusData!, ctx.deployment.networkId));

  const current = periodEnd(now, ctx.deployment.intervalMs);
  const caps = matched
    .filter((r) => r.rule?.kind === "cap")
    .map((r) => {
      const max = BigInt((r.rule as { ada: number }).ada * LOVELACE_PER_ADA);
      const spent = r.cap && r.cap.period === current ? BigInt(r.cap.accSpend) : 0n;
      return { lovelace: max, spentThisPeriod: spent, periodEnd: current, left: max - spent };
    })
    .sort((a, b) => (a.left < b.left ? -1 : 1));
  const merchantRules = matched.flatMap((r) => (r.rule?.kind === "merchants" ? [r.rule.merchants] : []));
  const allowed = merchantRules.find((m) => m.length > 0) ?? [];
  const big = matched.flatMap((r) => (r.rule?.kind === "bigPayment" ? [r.rule.thresholdAda] : []));
  const perPayment = matched.flatMap((r) => (r.rule?.kind === "paymentCap" ? [r.rule.ada] : []));
  const merchantCaps = matched.flatMap((r) =>
    (r.merchantCaps?.caps ?? []).map((c) => ({
      merchant: c.merchant,
      lovelace: BigInt(c.max),
      spentThisPeriod: r.merchantCaps!.period === current ? BigInt(c.spent) : 0n,
    })),
  );

  const hours = matched.flatMap((r) =>
    r.rule?.kind === "hours" ? [{ fromHour: r.rule.fromHour, toHour: r.rule.toHour }] : [],
  );
  const counts = matched
    .flatMap((r) => (r.rule?.kind === "payCount" ? [{ max: r.rule.max, state: r.payCount }] : []))
    .map((c) => ({ max: c.max, countThisPeriod: c.state && c.state.period === current ? c.state.count : 0 }))
    .sort((a, b) => a.max - a.countThisPeriod - (b.max - b.countThisPeriod));
  const expiries = matched.flatMap((r) => (r.rule?.kind === "expiry" ? [r.rule.untilMs] : []));

  return {
    lovelace: lovelaceOf(utxo.output.amount),
    cap: caps[0] ? { lovelace: caps[0].lovelace, spentThisPeriod: caps[0].spentThisPeriod, periodEnd: current } : null,
    merchants: allowed,
    frozen: merchantRules.some((m) => m.length === 0),
    bigPaymentThreshold: big.length ? BigInt(Math.min(...big) * LOVELACE_PER_ADA) : null,
    paymentCap: perPayment.length ? BigInt(adaToLovelace(Math.min(...perPayment))) : null,
    merchantCaps,
    hours,
    payCount: counts[0] ?? null,
    expiresAt: expiries.length ? Math.min(...expiries) : null,
    rules: matched,
  };
}

// ------------------------------------------------------------------ errors

export type UlyssesFailure =
  | "cap"
  | "merchant"
  | "self"
  | "frozen"
  | "approval"
  | "paymentCap"
  | "merchantCap"
  | "hours"
  | "payCount"
  | "expired"
  | "fee"
  | "admin"
  | "closed"
  | "unknown";

export const CLAUSE_MESSAGES: Record<UlyssesFailure, string> = {
  cap: "Over the budget of this period.",
  merchant: "That address is not an allowed merchant.",
  self: "The agent cannot pay itself.",
  frozen: "The wallet is frozen.",
  approval: "Big payment: it needs an owner's signature.",
  paymentCap: "Over the most a single payment may move.",
  merchantCap: "Over this merchant's budget for the period.",
  hours: "Outside the hours the wallet may pay in (UTC).",
  payCount: "Over the number of payments allowed this period.",
  expired: "The agent's key has expired: an owner must renew it.",
  fee: "The protocol fee is missing.",
  admin: "The factory limits rejected this change.",
  closed: "The wallet is closed.",
  unknown: "The wallet's rules rejected this payment.",
};

/**
 * Which rule refused a payment, from the evaluator's error. A failing withdraw-0
 * script is reported as `Reward[i]`, where `i` is its position among the
 * transaction's withdrawals, which the ledger sorts by reward address. In a
 * payment every withdrawal is a rule and they share the same address header, so
 * sorting the rule hashes gives the same order.
 */
export function clauseFromFailure(
  message: string,
  rules: { hash: string; rule: Rule }[],
  p: { to: string; agentAddress?: string },
): UlyssesFailure {
  const match = /Reward\[(\d+)\]/.exec(message);
  if (!match) return "unknown";
  const sorted = [...rules].sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0));
  const failed = sorted[Number(match[1])]?.rule;
  switch (failed?.kind) {
    case "cap":
      return "cap";
    case "merchants":
      if (failed.merchants.length === 0) return "frozen";
      return p.agentAddress && sameAddress(p.to, p.agentAddress) ? "self" : "merchant";
    case "bigPayment":
      return "approval";
    case "paymentCap":
      return "paymentCap";
    case "merchantCaps":
      return "merchantCap";
    case "hours":
      return "hours";
    case "payCount":
      return "payCount";
    case "expiry":
      return "expired";
    case "fee":
      return "fee";
    default:
      return "unknown";
  }
}

function causeMessage(err: unknown): string {
  const parts: string[] = [];
  for (let e: unknown = err; e instanceof Error && parts.length < 6; e = (e as { cause?: unknown }).cause) {
    parts.push(e.message);
  }
  return parts.join(" | ");
}

export class UlyssesError extends Error {
  constructor(
    readonly reason: UlyssesFailure,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = "UlyssesError";
  }
}

/** The clause that stops a payment, checked off-chain with the same rules. */
export function precheckPayment(
  state: WalletState,
  p: { to: string; lovelace: bigint; agentAddress: string; ownerSigned?: boolean; now?: number },
): UlyssesFailure | null {
  const now = p.now ?? Date.now();
  if (state.frozen) return "frozen";
  // A payment needs a little time before the expiry for its validity range.
  if (state.expiresAt !== null && now + PAY_MARGIN_MS >= state.expiresAt) return "expired";
  if ((state.hours ?? []).some((w) => !hoursOpening(w, now))) return "hours";
  if (sameAddress(p.to, p.agentAddress)) return "self";
  if (!state.merchants.some((m) => sameAddress(m, p.to))) return "merchant";
  if (state.cap && state.cap.spentThisPeriod + p.lovelace > state.cap.lovelace) return "cap";
  if (state.payCount && state.payCount.countThisPeriod >= state.payCount.max) return "payCount";
  if (state.paymentCap !== null && p.lovelace > state.paymentCap) return "paymentCap";
  const to = paymentCredentialOf(p.to);
  if (
    state.merchantCaps.some(
      (c) => paymentCredentialOf(c.merchant) === to && c.spentThisPeriod + p.lovelace > c.lovelace,
    )
  ) {
    return "merchantCap";
  }
  if (state.bigPaymentThreshold !== null && p.lovelace > state.bigPaymentThreshold && !p.ownerSigned) {
    return "approval";
  }
  return null;
}

function sameAddress(a: string, b: string): boolean {
  return a.trim() === b.trim();
}

/** The payment credential of an address (key or script hash): what `merchant_cap` counts by. */
export function paymentCredentialOf(address: string): string {
  try {
    const { pubKeyHash, scriptHash } = deserializeAddress(address.trim());
    return pubKeyHash || scriptHash || address.trim();
  } catch {
    return address.trim();
  }
}

function keyHashOf(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) throw new Error(`${address} has no payment key`);
  return pubKeyHash;
}

// ------------------------------------------------------------------ builders

function builderFor(ctx: UlyssesContext): TxBuilder {
  return new TxBuilder({ network: ctx.network, provider: ctx.provider });
}

/** Rebuild the wallet datum for `rules` (with slots), keeping the state of kept caps. */
function datumFor(s: UlyssesScripts, rules: Rule[], onChain: ChainRule[]): WalletDatum {
  return {
    spenders: rules.map((rule) => {
      const hash = s.ruleHash(rule);
      const kept = onChain.find((r) => r.hash === hash);
      const data: Data = kept?.payCount
        ? paymentCountData(kept.payCount.period, kept.payCount.count)
        : kept?.cap
        ? spendingPeriodStateToData(kept.cap)
        : kept?.merchantCaps
          ? merchantCapsData(
              kept.merchantCaps.period,
              kept.merchantCaps.caps.map((c) => ({ merchant: c.merchant, maxLovelace: c.max, spent: c.spent })),
            )
          : initialRuleData(rule);
      return { scriptHash: hash, data };
    }),
    depositors: [{ scriptHash: s.depositHash, data: 0 }],
  };
}

async function chainState(ctx: UlyssesContext, s: UlyssesScripts) {
  const wallet = await walletUtxo(ctx, s);
  // Matched to the menus, so each rule's state is decoded by its kind.
  const onChain = rulesFromChain(s, decodeWalletDatum(wallet.output.plutusData!, ctx.deployment.networkId));
  const rules = onChain.map((r) => {
    if (!r.rule) throw new UlyssesError("unknown", `Rule ${r.hash} is not in the factory menus.`);
    return r.rule;
  });
  return { wallet, onChain, rules };
}

export interface PayInput {
  /** The agent's wallet: signs, pays the fee and gets the change. */
  agent: TxWallet;
  agentKeyHash: string;
  /** Ignored: the rules are read from the chain. Kept for compatibility. */
  rules?: Rule[];
  to: string;
  lovelace: bigint;
  /** How long the transaction stays valid (ms). */
  validForMs?: number;
  /** Extra signers, e.g. an owner approving a big payment. */
  extraSigners?: string[];
  now?: number;
}

/** A payment from the wallet, signed by the agent. */
export async function buildPay(ctx: UlyssesContext, p: PayInput): Promise<BuiltTx> {
  const s = ulyssesScripts(ctx.deployment);
  const builder = builderFor(ctx);
  // The rules come from the chain: what the wallet enforces is what we invoke.
  const [{ wallet, onChain, rules }, settings] = await Promise.all([chainState(ctx, s), settingsUtxo(ctx, s)]);

  const window = p.validForMs ?? (typeof ctx.network === "string" ? VALIDITY_WINDOW_MS : DEVNET_VALIDITY_WINDOW_MS);
  const now = p.now ?? Date.now();
  const range = payValidity(now, ctx.deployment.intervalMs, window);
  const first = slotStart(builder, range.from);
  const end = periodEnd(first, ctx.deployment.intervalMs);
  const timed = clauseValidity({ from: first, until: Math.min(first + window, end - 1_000) }, rules, now);
  // Rounding to a slot must not move the start before a window's opening.
  let from = slotStart(builder, timed.from);
  if (from < timed.from) from = builder.timeAt(builder.slotAt(timed.from) + 1);
  const until = timed.until;

  const datum = datumFor(s, rules, onChain);
  datum.spenders = datum.spenders.map((entry) => {
    const chain = onChain.find((r) => r.hash === entry.scriptHash);
    if (chain?.payCount) {
      // One more payment in this period, or the first of a new one.
      const continuing = chain.payCount.period === end;
      return { scriptHash: entry.scriptHash, data: paymentCountData(end, (continuing ? chain.payCount.count : 0) + 1) };
    }
    if (chain?.merchantCaps) {
      // Each merchant's budget grows by what it receives here (only `p.to`).
      const continuing = chain.merchantCaps.period === end;
      const to = paymentCredentialOf(p.to);
      return {
        scriptHash: entry.scriptHash,
        data: merchantCapsData(
          end,
          chain.merchantCaps.caps.map((c) => ({
            merchant: c.merchant,
            maxLovelace: c.max,
            spent:
              (continuing ? c.spent : 0) + (paymentCredentialOf(c.merchant) === to ? Number(p.lovelace) : 0),
          })),
        ),
      };
    }
    if (!chain?.cap) return entry;
    const spent = chain.cap.period === end ? chain.cap.accSpend : 0;
    return {
      scriptHash: entry.scriptHash,
      data: spendingPeriodStateToData({ period: end, accSpend: spent + Number(p.lovelace) }),
    };
  });

  const walletLovelace = lovelaceOf(wallet.output.amount);
  const change: Asset[] = wallet.output.amount.map((a) =>
    a.unit === "lovelace" ? { unit: "lovelace", quantity: (walletLovelace - p.lovelace).toString() } : a,
  );

  // The protocol fee: paid by the agent, sized from the outflow.
  const feeParts = [];
  if (rules.some((r) => r.kind === "fee")) {
    const protocol = ctx.deployment.protocol;
    if (!protocol) throw new UlyssesError("unknown", "Fee rule without a protocol deployment.");
    const fee = protocolFeeSettings(protocol, ctx.deployment.networkId);
    const feeSettings = await findUnit(ctx.provider, fee.address, fee.unit);
    if (!feeSettings) throw new UlyssesError("unknown", "Protocol fee settings not found.");
    feeParts.push(
      referenceInput({ utxo: feeSettings }),
      output({
        address: protocol.fee.address,
        value: { lovelace: feeFor(p.lovelace, protocol.fee) },
      }),
    );
  }

  const refs = await referenceScripts(ctx.provider, s.limitsAddress);
  const datumData = walletDatumToData(datum);
  try {
    return await builder.build(
      [
        ...feeParts,
        [p.agentKeyHash, ...(p.extraSigners ?? [])].map((keyHash) => guard.pubKey({ keyHash })),
        rules.map((r) => invoke(source(s.ruleScript(r), refs))),
        validity({ from, until }),
        spend.plutus({
          utxo: wallet,
          script: source(s.wallet, refs),
          redeemer: { data: walletSpendRedeemer() },
        }),
        referenceInput({ utxo: settings }),
        output({ address: p.to, value: { lovelace: p.lovelace } }),
        output({ label: "wallet", address: wallet.output.address, value: change, datum: { type: "inline", data: datumData } }),
      ],
      { payer: p.agent, after: ctx.chain?.after() },
    );
  } catch (err) {
    const reason = clauseFromFailure(
      causeMessage(err),
      rules.map((rule) => ({ hash: s.ruleHash(rule), rule })),
      { to: p.to, agentAddress: await p.agent.getChangeAddress().catch(() => undefined) },
    );
    throw new UlyssesError(reason, CLAUSE_MESSAGES[reason], err);
  }
}

const UNIT = mConStr0([]);

export function invoke(script: ScriptSource) {
  return withdrawal.plutus({ script, redeemer: { data: UNIT }, amount: 0n });
}

function stakeOf(script: PlutusScript) {
  return { type: "SCRIPT" as const, value: scriptHash(script) };
}

export function register(script: PlutusScript, refs: Map<string, UTxO>) {
  return certificate.stakeRegistration({
    stake: stakeOf(script),
    witness: { plutus: source(script, refs), redeemer: { data: UNIT } },
  });
}

function deregister(script: PlutusScript, refs: Map<string, UTxO>) {
  return certificate.stakeDeregistration({
    stake: stakeOf(script),
    witness: { plutus: source(script, refs), redeemer: { data: UNIT } },
  });
}

export interface AdminInput {
  /** An owner's wallet: signs, pays the fee and the 2 tADA deposit per added rule. */
  owner: TxWallet;
  ownerKeyHash?: string;
  now?: number;
}

/** Owner authorization: limits as reference input, the owner's signature, `ulysses_admin` invoked. */
async function adminParts(ctx: UlyssesContext, s: UlyssesScripts, ownerKeyHash: string, refs: Map<string, UTxO>) {
  return [
    referenceInput({ utxo: await limitsUtxo(ctx, s) }),
    guard.pubKey({ keyHash: ownerKeyHash }),
    invoke(source(s.admin, refs)),
  ];
}

/** Replace the wallet's rules with `to`, in one `UpdatePermissions`. */
export async function buildUpdateRules(
  ctx: UlyssesContext,
  p: AdminInput & {
    /** Ignored: the current rules are read from the chain. Kept for compatibility. */
    from?: Rule[];
    to: Rule[];
    /** Measurements only: skip the MAX_CLAUSES check. */
    overClauseLimit?: boolean;
    /**
     * Script hashes of added rules whose credential somebody registered ahead
     * of time (a legacy registration needs no witness, spec §8): each is
     * unregistered and registered again in this transaction, as
     * `buildAgentFreeze` does. `sendUpdateRules` fills it from the ledger's
     * refusal.
     */
    reregister?: string[];
  },
): Promise<BuiltTx> {
  const s = ulyssesScripts(ctx.deployment);
  const builder = builderFor(ctx);
  const { wallet, onChain, rules: from } = await chainState(ctx, s);
  const to = assignSlots(from, p.to);
  const owner = p.ownerKeyHash ?? keyHashOf(await p.owner.getChangeAddress());
  const refs = await referenceScripts(ctx.provider, s.limitsAddress);

  if (to.length > MAX_CLAUSES && !p.overClauseLimit) {
    throw new UlyssesError("admin", `At most ${MAX_CLAUSES} clauses: every payment runs all of them.`);
  }
  const fromHashes = new Set(from.map((r) => s.ruleHash(r)));
  const toHashes = new Set(to.map((r) => s.ruleHash(r)));
  const added = to.filter((r) => !fromHashes.has(s.ruleHash(r)));
  const removed = from.filter((r) => !toHashes.has(s.ruleHash(r)));

  try {
    return await builder.build(
      [
        ...(await adminParts(ctx, s, owner, refs)),
        validity({ from: slotStart(builder, (p.now ?? Date.now()) - VALIDITY_BACKDATE_MS) }),
        removed.map((r) => deregister(s.ruleScript(r), refs)),
        added.flatMap((r) =>
          registrationPlan(s.ruleHash(r), p.reregister).map((step) =>
            step === "deregister" ? deregister(s.ruleScript(r), refs) : register(s.ruleScript(r), refs),
          ),
        ),
        spend.plutus({
          utxo: wallet,
          script: source(s.wallet, refs),
          redeemer: { data: (tx) => walletUpdatePermissionsRedeemer(tx.output("wallet")) },
        }),
        output({
          label: "wallet",
          address: wallet.output.address,
          value: wallet.output.amount,
          datum: { type: "inline", data: walletDatumToData(datumFor(s, to, onChain)) },
        }),
      ],
      { payer: p.owner },
    );
  } catch (err) {
    throw new UlyssesError("admin", "The factory limits rejected this change.", err);
  }
}

/**
 * Freeze the wallet as the AGENT, with no owner: add one empty merchant slot.
 * `ulysses_admin` lets the wallet's members do exactly this and nothing else, so
 * the agent can stop itself (a suspected prompt injection, a leaked key) but can
 * never undo it: unfreezing removes a rule, which only owners can do. The agent
 * pays the fee and the 2 ADA deposit of the slot; the owner gets the deposit
 * back when unfreezing.
 */
export async function buildAgentFreeze(
  ctx: UlyssesContext,
  p: {
    agent: TxWallet;
    agentKeyHash: string;
    /**
     * The slot's credential is registered already. Anybody can register a
     * script credential ahead of time (a plain registration needs no witness);
     * with this set, the freeze unregisters and registers it again in the same
     * transaction, so nobody can block a freeze that way. See `isAlreadyRegistered`.
     */
    reregister?: boolean;
    now?: number;
  },
): Promise<BuiltTx> {
  const s = ulyssesScripts(ctx.deployment);
  const builder = builderFor(ctx);
  const [{ wallet, onChain, rules }, settings, limits] = await Promise.all([
    chainState(ctx, s),
    settingsUtxo(ctx, s),
    limitsUtxo(ctx, s),
  ]);
  if (rules.some((r) => r.kind === "merchants" && r.merchants.length === 0)) {
    throw new UlyssesError("frozen", "The wallet is already frozen.");
  }
  const taken = new Set(rules.flatMap((r) => (r.kind === "merchants" ? [r.slot] : [])));
  const slot = MERCHANT_SLOTS.find((n) => !taken.has(n));
  if (slot === undefined) throw new UlyssesError("admin", "No free merchant slot to freeze with.");
  const freeze: Rule = { kind: "merchants", merchants: [], slot };
  const script = s.ruleScript(freeze);
  const refs = await referenceScripts(ctx.provider, s.limitsAddress);

  try {
    return await builder.build(
      [
        referenceInput({ utxo: limits }),
        referenceInput({ utxo: settings }),
        guard.pubKey({ keyHash: p.agentKeyHash }),
        invoke(source(s.admin, refs)),
        validity({ from: slotStart(builder, (p.now ?? Date.now()) - VALIDITY_BACKDATE_MS) }),
        ...(p.reregister ? [deregister(script, refs)] : []),
        register(script, refs),
        spend.plutus({
          utxo: wallet,
          script: source(s.wallet, refs),
          redeemer: { data: (tx) => walletUpdatePermissionsRedeemer(tx.output("wallet")) },
        }),
        output({
          label: "wallet",
          address: wallet.output.address,
          value: wallet.output.amount,
          datum: { type: "inline", data: walletDatumToData(datumFor(s, [...rules, freeze], onChain)) },
        }),
      ],
      { payer: p.agent, after: ctx.chain?.after() },
    );
  } catch (err) {
    throw new UlyssesError("admin", "The wallet refused the freeze (is this key still its agent?).", err);
  }
}

/** How an added rule's credential is registered: again (after unregistering) if somebody got there first. */
export function registrationPlan(hash: string, reregister: string[] = []): ("deregister" | "register")[] {
  return reregister.includes(hash) ? ["deregister", "register"] : ["register"];
}

/** The script hashes a ledger refusal names as registered already. */
export function registeredHashesIn(err: unknown): string[] {
  const message = causeMessage(err);
  const found = new Set<string>();
  for (const m of message.matchAll(/(?:Registered|AlreadyRegistered|already registered)[^]*?([0-9a-f]{56})/gi)) {
    found.add(m[1]!.toLowerCase());
  }
  return [...found];
}

/**
 * Build, sign and submit a rules update; if the ledger refuses it because a
 * rule's credential was registered ahead of time, unregister and register that
 * credential in the same update and try once more.
 */
export async function sendUpdateRules<T>(
  ctx: UlyssesContext,
  p: Parameters<typeof buildUpdateRules>[1],
  send: (built: BuiltTx) => Promise<T>,
): Promise<T> {
  try {
    return await send(await buildUpdateRules(ctx, p));
  } catch (err) {
    const hashes = isAlreadyRegistered(err) ? registeredHashesIn(err) : [];
    if (!hashes.length) throw err;
    return send(await buildUpdateRules(ctx, { ...p, reregister: [...(p.reregister ?? []), ...hashes] }));
  }
}

/** Whether a submit failed because a stake credential was registered already. */
export function isAlreadyRegistered(err: unknown): boolean {
  return /StakeKeyRegisteredDELEG|StakeKeyAlreadyRegistered|already registered/i.test(causeMessage(err));
}

/** Close the wallet: everything goes to `to` (only the recovery address passes). */
export async function buildClose(
  ctx: UlyssesContext,
  p: AdminInput & { /** Ignored: read from the chain. */ rules?: Rule[]; to?: string },
): Promise<BuiltTx> {
  const s = ulyssesScripts(ctx.deployment);
  const builder = builderFor(ctx);
  const { wallet, rules } = await chainState(ctx, s);
  const owner = p.ownerKeyHash ?? keyHashOf(await p.owner.getChangeAddress());
  const refs = await referenceScripts(ctx.provider, s.limitsAddress);
  const funds = wallet.output.amount.filter((a) => a.unit !== s.walletUnit);

  try {
    return await builder.build(
      [
        ...(await adminParts(ctx, s, owner, refs)),
        rules.map((r) => deregister(s.ruleScript(r), refs)),
        deregister(s.depositScript, refs),
        spend.plutus({
          utxo: wallet,
          script: source(s.wallet, refs),
          redeemer: { data: walletCloseRedeemer() },
        }),
        mint.plutus({
          script: source(s.wallet, refs),
          redeemer: { data: walletBurnRedeemer() },
          assets: { [ULYSSES_WALLET_TOKEN_NAME]: -1n },
        }),
        output({ address: p.to ?? ctx.deployment.recoveryAddress, value: funds }),
      ],
      { payer: p.owner },
    );
  } catch (err) {
    throw new UlyssesError("admin", "Closing is only allowed towards the recovery address.", err);
  }
}

/** Add funds to the wallet. Deposits need an owner's signature (`owner_deposit`). */
export async function buildDeposit(
  ctx: UlyssesContext,
  p: { payer: TxWallet; ownerKeyHash?: string; lovelace: bigint },
): Promise<BuiltTx> {
  const s = ulyssesScripts(ctx.deployment);
  const { wallet, onChain, rules } = await chainState(ctx, s);
  const refs = await referenceScripts(ctx.provider, s.limitsAddress);
  const owner = p.ownerKeyHash ?? keyHashOf(await p.payer.getChangeAddress());
  const datum = datumFor(s, rules, onChain);
  const lovelace = lovelaceOf(wallet.output.amount) + p.lovelace;
  return builderFor(ctx).build(
    [
      guard.pubKey({ keyHash: owner }),
      invoke(source(s.depositScript, refs)),
      spend.plutus({
        utxo: wallet,
        script: source(s.wallet, refs),
        redeemer: { data: (tx) => walletDepositRedeemer(tx.output("wallet")) },
      }),
      output({
        label: "wallet",
        address: wallet.output.address,
        value: wallet.output.amount.map((a) => (a.unit === "lovelace" ? { unit: "lovelace", quantity: lovelace.toString() } : a)),
        datum: { type: "inline", data: walletDatumToData(datum) },
      }),
    ],
    { payer: p.payer },
  );
}

/** The wallet's active rules, recovered from the chain alone. */
export async function activeRules(ctx: UlyssesContext): Promise<Rule[]> {
  return (await chainState(ctx, ulyssesScripts(ctx.deployment))).rules;
}
