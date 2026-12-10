/**
 * Ulysses: rotate or revoke the agent key.
 *
 * The agent is the only member of the wallet config, a contracts-library
 * Settings instance owned by the owner. A change is proposed, waits for the
 * Settings delay, and is then applied. Revoking sets the members to the owner,
 * so the old agent key can no longer sign a spend.
 */
import {
  type BuiltTx,
  deserializeDatum,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  applyParts,
  proposalTiming,
  proposeParts,
  SETTINGS_TOKEN_NAME,
  type SettingsDatum,
  slotStart,
  walletConfigToData,
  type WalletConfig,
} from "@contracts-library/meshjs";

import { ulyssesScripts } from "./scripts.js";
import { cleanUtxo, type UlyssesContext, UlyssesError } from "./wallet.js";

/** Short validity so a fresh devnet can translate it; plenty for one signature. */
const PROPOSE_TTL_MS = 120_000;
const BACKDATE_MS = 60_000;

type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  int?: number | bigint;
  bytes?: string;
  list?: PlutusJson[];
};

function decodeConfig(value: PlutusJson | undefined): WalletConfig {
  const [members, threshold] = value?.fields ?? [];
  return {
    members: (members?.list ?? []).map((m) => m.bytes ?? ""),
    threshold: Number(threshold?.int ?? 0),
  };
}

function decodeOption(value: PlutusJson | undefined): PlutusJson | null {
  return Number(value?.constructor) === 0 ? (value?.fields?.[0] ?? null) : null;
}

export interface AgentKeyState {
  current: WalletConfig;
  pending: { config: WalletConfig; applyAfter: number } | null;
}

async function settingsUtxo(ctx: UlyssesContext): Promise<UTxO> {
  const s = ulyssesScripts(ctx.deployment);
  const utxos = await ctx.provider.fetchAddressUTxOs(s.settingsAddress, s.settingsPolicy + SETTINGS_TOKEN_NAME);
  const utxo = utxos.find((u) => u.output.plutusData !== undefined);
  if (!utxo) throw new UlyssesError("unknown", "Wallet settings UTxO not found.");
  return cleanUtxo(utxo);
}

function decode(utxo: UTxO): { state: AgentKeyState; datum: SettingsDatum } {
  const json = deserializeDatum<PlutusJson>(utxo.output.plutusData!);
  const [current, next, nextApply] = json.fields ?? [];
  const nextValue = decodeOption(next);
  const applyAfter = decodeOption(nextApply);
  const currentConfig = decodeConfig(current);
  const pending =
    nextValue && applyAfter?.int !== undefined
      ? { config: decodeConfig(nextValue), applyAfter: Number(applyAfter.int) }
      : null;
  return {
    state: { current: currentConfig, pending },
    datum: {
      current: walletConfigToData(currentConfig),
      next: pending ? walletConfigToData(pending.config) : null,
      nextApply: pending ? pending.applyAfter : null,
    },
  };
}

/** Who can sign payments now, and any change waiting for the delay. */
export async function readAgentKey(ctx: UlyssesContext): Promise<AgentKeyState> {
  return decode(await settingsUtxo(ctx)).state;
}

/**
 * Propose new members for the wallet config: `[newAgentKeyHash]` to rotate,
 * or `[ownerKeyHash]` to revoke the agent. Signed by the first owner.
 */
export async function buildProposeAgent(
  ctx: UlyssesContext,
  p: { owner: TxWallet; members: string[]; now?: number },
): Promise<{ built: BuiltTx; applyAfter: number }> {
  const s = ulyssesScripts(ctx.deployment);
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const utxo = await settingsUtxo(ctx);
  const { datum } = decode(utxo);
  const validFrom = slotStart(builder, (p.now ?? Date.now()) - BACKDATE_MS);
  const timing = { validFrom, applyDelay: ctx.deployment.applyDelayMs, ttlMs: PROPOSE_TTL_MS };
  const built = await builder.build(
    proposeParts({
      ...timing,
      script: s.settings,
      settingsUtxo: utxo,
      datum,
      newValue: walletConfigToData({ members: p.members, threshold: 1 }),
      proposeAuth: { kind: "key", hash: ctx.deployment.owners[0]! },
    }),
    { payer: p.owner },
  );
  return { built, applyAfter: proposalTiming(timing).nextApply };
}

/** Apply a proposed change once its delay has passed. */
export async function buildApplyAgent(
  ctx: UlyssesContext,
  p: { owner: TxWallet; now?: number },
): Promise<BuiltTx> {
  const s = ulyssesScripts(ctx.deployment);
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const utxo = await settingsUtxo(ctx);
  const { state, datum } = decode(utxo);
  if (!state.pending) throw new UlyssesError("unknown", "There is no proposed change to apply.");
  const now = p.now ?? Date.now();
  // The lower validity bound must be at or after applyAfter, rounded up to a slot.
  const from = state.pending.applyAfter + 1_000;
  if (now < from + 1_000) {
    throw new UlyssesError("unknown", `The change can be applied after ${new Date(state.pending.applyAfter).toISOString()}.`);
  }
  return builder.build(
    applyParts({
      script: s.settings,
      settingsUtxo: utxo,
      datum,
      validFrom: slotStart(builder, Math.max(from, now - BACKDATE_MS)),
      applyAuth: { kind: "key", hash: ctx.deployment.owners[0]! },
    }),
    { payer: p.owner },
  );
}
