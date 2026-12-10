/**
 * Leash from the terminal.
 *
 *   just -f off-chain/Justfile status
 *   just -f off-chain/Justfile pay <merchant name or address> <ada>     (AGENT_MNEMONIC)
 *   just -f off-chain/Justfile freeze | unfreeze                         (OWNER_MNEMONIC)
 *   just -f off-chain/Justfile cap <ada>                                 (OWNER_MNEMONIC)
 *   just -f off-chain/Justfile close                                     (OWNER_MNEMONIC)
 *   just -f off-chain/Justfile request <merchant> <ada>                  (AGENT_MNEMONIC) big payment
 *   just -f off-chain/Justfile pending | approve <id> | reject <id>      (OWNER_MNEMONIC to approve)
 *
 * Reads the wallet from deployments/<network>.json and the keys from
 * off-chain/.env.local. The agent key can only pay within the rules; the
 * owner key changes rules within the factory limits.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { deserializeAddress } from "@meshsdk/core";

import {
  activeRules,
  buildClose,
  leashScripts,
  publishReferenceScripts,
  buildPay,
  buildUpdateRules,
  type LeashContext,
  LeashError,
  precheckPayment,
  readWallet,
  type Rule,
} from "./leash/index.js";
import {
  createProvider,
  type DeploymentRecord,
  loadDeploymentRecord,
  loadEnv,
  resolveNetwork,
  saveDeploymentRecord,
  waitForTx,
  walletFromMnemonic,
} from "./node.js";

const ADA = 1_000_000n;

/** Big payments the agent asked for, waiting for an owner (no secrets: signed transactions only). */
const PENDING_FILE = "pending-approvals.json";
/** How long an approval request stays valid: enough for a human to look at it. */
const APPROVAL_WINDOW_MS = 30 * 60_000;

interface PendingApproval {
  id: string;
  to: string;
  lovelace: string;
  txHash: string;
  /** The transaction with the agent's signature, missing the owner's. */
  partialTx: string;
  requestedAt: string;
  approver: string;
}

function loadPending(): PendingApproval[] {
  return existsSync(PENDING_FILE) ? (JSON.parse(readFileSync(PENDING_FILE, "utf8")) as PendingApproval[]) : [];
}

function savePending(list: PendingApproval[]): void {
  writeFileSync(PENDING_FILE, JSON.stringify(list, null, 2) + "\n");
}

function words(name: string): string[] {
  const value = (process.env[name] ?? "").trim();
  if (!value) throw new Error(`Set ${name} in off-chain/.env.local`);
  return value.split(/\s+/);
}

function ada(lovelace: bigint): string {
  return (Number(lovelace) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 });
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const env = loadEnv();
  const provider = createProvider(env.provider);
  const network = await resolveNetwork(env, provider);
  const record: DeploymentRecord = loadDeploymentRecord(env.network);
  const ctx: LeashContext = { provider, network, deployment: record.deployment };

  const send = async (built: { sign(): Promise<unknown>; submit(): Promise<unknown>; txHash: string }) => {
    await built.sign();
    await built.submit();
    console.log(`Sent ${built.txHash}, waiting for confirmation...`);
    await waitForTx(provider, built.txHash);
    console.log(`Confirmed: https://preprod.cardanoscan.io/transaction/${built.txHash}`);
  };

  const publishRules = async (rules: Rule[]) => {
    const owner = await walletFromMnemonic(words("OWNER_MNEMONIC"), provider, env.networkId);
    const s = leashScripts(record.deployment);
    const sent = await publishReferenceScripts(
      { provider, network },
      { payer: owner.wallet, address: s.limitsAddress, scripts: [], rules, scriptsOf: s, send: async (b) => { await send(b); return b.txHash; } },
    );
    return { owner, sent };
  };

  const updateRules = async (to: Rule[]) => {
    // Publish the new rules first, with their descriptors, so any client can read them back.
    const { owner } = await publishRules(to);
    await send(await buildUpdateRules(ctx, { owner: owner.wallet, ownerKeyHash: owner.keyHash, from: record.rules, to }));
    record.rules = to;
    saveDeploymentRecord(record);
  };

  switch (command) {
    case "status": {
      const state = await readWallet(ctx, record.rules);
      console.log(`Wallet      ${record.scripts.walletAddress}`);
      console.log(`Balance     ${ada(state.lovelace)} tADA`);
      if (state.cap) {
        const left = state.cap.lovelace - state.cap.spentThisPeriod;
        const resets = new Date(state.cap.periodEnd).toISOString();
        console.log(`Cap         ${ada(state.cap.lovelace)} tADA per period, ${ada(left)} left, resets ${resets}`);
      }
      console.log(`Frozen      ${state.frozen ? "yes" : "no"}`);
      if (state.bigPaymentThreshold !== null) {
        console.log(`Approval    payments above ${ada(state.bigPaymentThreshold)} tADA need an owner`);
      }
      const names = Object.fromEntries(Object.entries(record.merchants).map(([n, a]) => [a, n]));
      console.log(`Merchants   ${state.merchants.map((m) => names[m] ?? m).join(", ") || "none"}`);
      const unknown = state.rules.filter((r) => r.rule === null);
      if (unknown.length) console.log(`Warning     ${unknown.length} on-chain rule(s) not in deployments file`);
      return;
    }
    case "pay": {
      const [target, amount] = args;
      if (!target || !amount) throw new Error("Usage: pay <merchant name or address> <ada>");
      const to = record.merchants[target] ?? target;
      const lovelace = BigInt(Math.round(Number(amount) * 1e6));
      if (lovelace < ADA) throw new Error("Payments start at 1 tADA (Cardano min-UTxO)");
      const agent = await walletFromMnemonic(words("AGENT_MNEMONIC"), provider, env.networkId);
      const state = await readWallet(ctx, record.rules);
      const clause = precheckPayment(state, { to, lovelace, agentAddress: agent.address });
      if (clause === "approval") {
        console.log(`This is a big payment: it needs an owner. Use: just -f off-chain/Justfile request ${target} ${amount}`);
        console.log("Sending it anyway without the owner, to show the chain refuses it.");
      } else if (clause) {
        console.log(`Precheck: this payment breaks the "${clause}" clause. Sending it anyway to show the chain refuses it.`);
      }
      await send(await buildPay(ctx, { agent: agent.wallet, agentKeyHash: agent.keyHash, rules: record.rules, to, lovelace }));
      return;
    }
    case "request": {
      const [target, amount] = args;
      if (!target || !amount) throw new Error("Usage: request <merchant name or address> <ada>");
      const to = record.merchants[target] ?? target;
      const lovelace = BigInt(Math.round(Number(amount) * 1e6));
      const agent = await walletFromMnemonic(words("AGENT_MNEMONIC"), provider, env.networkId);
      const state = await readWallet(ctx, record.rules);
      const clause = precheckPayment(state, { to, lovelace, agentAddress: agent.address, ownerSigned: true });
      if (clause) throw new LeashError(clause, `This payment would be refused even with an owner: "${clause}" clause.`);
      // The approving owner: the server owner key by default (owners[0]).
      const approver = record.deployment.owners[0]!;
      const built = await buildPay(ctx, {
        agent: agent.wallet,
        agentKeyHash: agent.keyHash,
        rules: record.rules,
        to,
        lovelace,
        extraSigners: [approver],
        validForMs: APPROVAL_WINDOW_MS,
      });
      await built.sign();
      const pending = loadPending();
      const id = built.txHash.slice(0, 8);
      pending.push({
        id,
        to,
        lovelace: lovelace.toString(),
        txHash: built.txHash,
        partialTx: built.partialTx,
        requestedAt: new Date().toISOString(),
        approver,
      });
      savePending(pending);
      console.log(`Approval requested: ${id} (${ada(lovelace)} tADA to ${target}). Valid for 30 minutes.`);
      console.log(`The owner runs: just -f off-chain/Justfile approve ${id}`);
      return;
    }
    case "pending": {
      const pending = loadPending();
      if (!pending.length) return console.log("No payments waiting for approval.");
      const names = Object.fromEntries(Object.entries(record.merchants).map(([n, a]) => [a, n]));
      for (const p of pending) {
        console.log(`${p.id}  ${ada(BigInt(p.lovelace))} tADA to ${names[p.to] ?? p.to}  requested ${p.requestedAt}`);
      }
      return;
    }
    case "approve": {
      const pending = loadPending();
      const p = pending.find((x) => x.id === args[0]);
      if (!p) throw new Error(`No pending approval ${args[0] ?? ""}. See: just -f off-chain/Justfile pending`);
      const owner = await walletFromMnemonic(words("OWNER_MNEMONIC"), provider, env.networkId);
      if (deserializeAddress(owner.address).pubKeyHash !== p.approver) {
        throw new Error("OWNER_MNEMONIC is not the owner this payment was requested from.");
      }
      const signed = await owner.wallet.signTx(p.partialTx, true);
      const txHash = await provider.submitTx(signed);
      savePending(pending.filter((x) => x.id !== p.id));
      console.log(`Approved and sent ${txHash}, waiting for confirmation...`);
      await waitForTx(provider, txHash);
      console.log(`Confirmed: https://preprod.cardanoscan.io/transaction/${txHash}`);
      return;
    }
    case "reject": {
      const pending = loadPending();
      if (!pending.some((x) => x.id === args[0])) throw new Error(`No pending approval ${args[0] ?? ""}`);
      savePending(pending.filter((x) => x.id !== args[0]));
      console.log(`Rejected ${args[0]}. Without the owner's signature that transaction can never be submitted.`);
      return;
    }
    case "publish-rules": {
      const { sent } = await publishRules(record.rules);
      console.log(sent.length ? `Published ${sent.length} transaction(s) with rule descriptors.` : "Every rule is already published.");
      return;
    }
    case "rules": {
      const rules = await activeRules(ctx);
      for (const r of rules) console.log(JSON.stringify(r));
      return;
    }
    case "freeze":
      return updateRules([...record.rules, { kind: "merchants", merchants: [] }]);
    case "unfreeze":
      return updateRules(record.rules.filter((r) => !(r.kind === "merchants" && r.merchants.length === 0)));
    case "cap": {
      const value = Number(args[0]);
      if (!record.deployment.capMenuAda.includes(value)) {
        throw new Error(`The cap must be one of ${record.deployment.capMenuAda.join(", ")} tADA`);
      }
      return updateRules([...record.rules.filter((r) => r.kind !== "cap"), { kind: "cap", ada: value }]);
    }
    case "close": {
      const owner = await walletFromMnemonic(words("OWNER_MNEMONIC"), provider, env.networkId);
      await send(await buildClose(ctx, { owner: owner.wallet, ownerKeyHash: owner.keyHash, rules: record.rules }));
      return;
    }
    default:
      console.log(
        "Commands: status | pay <merchant> <ada> | request <merchant> <ada> | pending | approve <id> | reject <id> | freeze | unfreeze | cap <ada> | close",
      );
  }
}

main().catch((err) => {
  if (err instanceof LeashError) {
    console.error(`Rejected (${err.reason}): ${err.message}`);
    const cause = err.cause instanceof Error ? err.cause.message : "";
    if (cause) console.error(`  ${cause.split("\n")[0]}`);
  } else {
    console.error(err instanceof Error ? err.message : err);
  }
  process.exit(1);
});
