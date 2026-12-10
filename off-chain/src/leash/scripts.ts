/**
 * Leash: every script of one wallet, derived from its deployment record.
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
  lovelaceSpendingPeriodLimitScript,
  SETTINGS_TOKEN_NAME,
  settingsScript,
  smartWalletScript,
  spendingPeriodStateToData,
} from "@contracts-library/meshjs";

import { bundledBlueprint } from "../blueprint.generated.js";
import { findValidator, type Blueprint } from "../contract.js";

export const LEASH_LIMITS_TOKEN_NAME = stringToHex("leash-limits");
export const LEASH_WALLET_TOKEN_NAME = stringToHex("leash-wallet");
export const LOVELACE_PER_ADA = 1_000_000;

/** A UTxO reference. */
export type Ref = { txHash: string; outputIndex: number };

/** What the owner chooses when creating a wallet. */
export interface LeashConfig {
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
}

/** A deployed wallet: its config plus the one-shot seeds that fix its hashes. */
export interface LeashDeployment extends LeashConfig {
  networkId: 0 | 1;
  settingsSeed: Ref;
  limitsSeed: Ref;
  walletSeed: Ref;
}

/** One clause of the wallet, as the app describes it. */
export type Rule =
  | { kind: "cap"; ada: number }
  | { kind: "merchants"; merchants: string[] }
  | { kind: "bigPayment"; thresholdAda: number };

function blueprint(): Blueprint {
  if (bundledBlueprint === null) {
    throw new Error("No blueprint bundled: run `just build` first.");
  }
  return bundledBlueprint as Blueprint;
}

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
export function leashScripts(d: LeashDeployment) {
  const bp = blueprint();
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
    applyParamsToScript(findValidator(bp, "leash_limits.mint"), [refToData(d.limitsSeed)], "Mesh"),
  );
  const limitsPolicy = scriptHash(limits);

  const admin = v3(
    applyParamsToScript(findValidator(bp, "leash_admin.withdraw"), [limitsPolicy], "Mesh"),
  );
  const adminHash = scriptHash(admin);

  const wallet = smartWalletScript({
    seedUtxo: d.walletSeed,
    settingsPolicy,
    settingsTokenName: SETTINGS_TOKEN_NAME,
    walletTokenName: LEASH_WALLET_TOKEN_NAME,
    admin: { kind: "script", hash: adminHash },
  });
  const walletHash = scriptHash(wallet);
  const walletCredential: Credential = { kind: "script", hash: walletHash };

  const capScript = (ada: number) =>
    lovelaceSpendingPeriodLimitScript({
      wallet: walletCredential,
      walletTokenName: LEASH_WALLET_TOKEN_NAME,
      interval: d.intervalMs,
      maxSpend: ada * LOVELACE_PER_ADA,
    });

  const merchantScript = (merchants: string[]) =>
    v3(
      applyParamsToScript(
        findValidator(bp, "merchant_only.withdraw"),
        [
          credentialToData(walletCredential),
          LEASH_WALLET_TOKEN_NAME,
          merchants.map((m) => addressToData(m)),
        ],
        "Mesh",
      ),
    );

  const bigPaymentScript = (thresholdAda: number) =>
    v3(
      applyParamsToScript(
        findValidator(bp, "big_payment_approval.withdraw"),
        [
          credentialToData(walletCredential),
          LEASH_WALLET_TOKEN_NAME,
          thresholdAda * LOVELACE_PER_ADA,
          d.owners,
          d.ownerThreshold,
        ],
        "Mesh",
      ),
    );

  const ruleScript = (rule: Rule): PlutusScript => {
    switch (rule.kind) {
      case "cap":
        return capScript(rule.ada);
      case "merchants":
        return merchantScript(rule.merchants);
      case "bigPayment":
        return bigPaymentScript(rule.thresholdAda);
    }
  };

  const capMenu = d.capMenuAda.map((ada) => ({ ada, hash: scriptHash(capScript(ada)) }));

  /** The `LeashLimits` datum stored by `leash_limits`. */
  const limitsDatum: Data = mConStr0([
    d.owners,
    d.ownerThreshold,
    walletHash,
    LEASH_WALLET_TOKEN_NAME,
    capMenu.map((c) => c.hash),
    addressToData(d.recoveryAddress),
  ]);

  return {
    settings,
    settingsPolicy,
    settingsAddress: scriptAddress(settings, d.networkId),
    limits,
    limitsPolicy,
    limitsAddress: scriptAddress(limits, d.networkId),
    limitsUnit: limitsPolicy + LEASH_LIMITS_TOKEN_NAME,
    limitsDatum,
    admin,
    adminHash,
    wallet,
    walletHash,
    walletAddress: scriptAddress(wallet, d.networkId),
    walletUnit: walletHash + LEASH_WALLET_TOKEN_NAME,
    capMenu,
    ruleScript,
    ruleHash: (rule: Rule) => scriptHash(ruleScript(rule)),
  };
}

export type LeashScripts = ReturnType<typeof leashScripts>;

/** The initial `Data` a rule stores in the wallet datum when it is added. */
export function initialRuleData(rule: Rule): Data {
  return rule.kind === "cap" ? spendingPeriodStateToData({ period: 0, accSpend: 0 }) : 0;
}
