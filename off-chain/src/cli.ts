/**
 * Ulysses from the terminal.
 *
 *   just -f off-chain/Justfile status
 *   just -f off-chain/Justfile pay <merchant name or address> <ada>     (AGENT_MNEMONIC)
 *   just -f off-chain/Justfile freeze | unfreeze                         (OWNER_MNEMONIC)
 *   just -f off-chain/Justfile cap <ada>                                 (OWNER_MNEMONIC)
 *   just -f off-chain/Justfile close                                     (OWNER_MNEMONIC)
 *   just -f off-chain/Justfile request <merchant> <ada>                  (AGENT_MNEMONIC) big payment
 *   just -f off-chain/Justfile pending | approve <id> | reject <id>      (OWNER_MNEMONIC to approve)
 *   just -f off-chain/Justfile agent-freeze                              (AGENT_MNEMONIC) the agent stops itself
 *
 * Approval requests live in the Ulysses services queue when the deployment record
 * names one (or ULYSSES_SERVICES_URL is set), and in a local file otherwise.
 *
 * Reads the deployment from deployments/<network>.json and the rules from the chain and the keys from
 * off-chain/.env.local. The agent key can only pay within the rules; the
 * owner key changes rules within the factory limits.
 */
import { deserializeAddress } from "@meshsdk/core";

import {
  activeRules,
  approvalLink,
  buildAgentFreeze,
  buildClose,
  assignSlots,
  ulyssesScripts,
  publishReferenceScripts,
  buildPay,
  buildUpdateRules,
  sendUpdateRules,
  type UlyssesContext,
  UlyssesError,
  precheckPayment,
  queueClient,
  readWallet,
  type Rule,
  viewTx,
} from "./ulysses/index.js";
import {
  createProvider,
  type DeploymentRecord,
  loadDeploymentRecord,
  loadEnv,
  resolveNetwork,
  saveDeploymentRecord,
  waitForTx,
  walletFromMnemonic,
  withEndpointOverrides,
} from "./node.js";
import { loadPending, requestApproval, savePending } from "./pending.js";

const ADA = 1_000_000n;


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
  const ctx: UlyssesContext = { provider, network, deployment: record.deployment };
  const endpoints = withEndpointOverrides(record);
  const queue = endpoints.services ? queueClient(endpoints.services.url) : null;
  const walletAddress = String(record.scripts.walletAddress);
  /** Requests waiting for an owner: from the queue when there is one, else the local file. */
  const pendingRequests = async () =>
    queue
      ? (await queue.listRequests(walletAddress)).map((r) => ({ id: r.id.slice(0, 8), fullId: r.id, partialTx: r.tx, note: r.note }))
      : loadPending().map((p) => ({ id: p.id, fullId: p.txHash, partialTx: p.partialTx, note: "" }));

  const send = async (built: { sign(): Promise<unknown>; submit(): Promise<unknown>; txHash: string }) => {
    await built.sign();
    await built.submit();
    console.log(`Sent ${built.txHash}, waiting for confirmation...`);
    await waitForTx(provider, built.txHash);
    console.log(`Confirmed: https://preprod.cardanoscan.io/transaction/${built.txHash}`);
  };

  const updateRules = async (change: (current: Rule[]) => Rule[]) => {
    const owner = await walletFromMnemonic(words("OWNER_MNEMONIC"), provider, env.networkId);
    const to = change(await activeRules(ctx));
    // Scripts of rules this wallet has never used are published as reference
    // scripts first (owner pays), so payments stay small.
    const s = ulyssesScripts(record.deployment);
    await publishReferenceScripts(
      { provider, network },
      { payer: owner.wallet, address: s.limitsAddress, scripts: assignSlots(await activeRules(ctx), to).map((r) => s.ruleScript(r)), send: async (b) => { await send(b); return b.txHash; } },
    );
    await sendUpdateRules(ctx, { owner: owner.wallet, ownerKeyHash: owner.keyHash, to }, send);
    record.rules = await activeRules(ctx);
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
      if (state.paymentCap !== null) {
        console.log(`Per payment at most ${ada(state.paymentCap)} tADA`);
      }
      const names = Object.fromEntries(Object.entries(record.merchants).map(([n, a]) => [a, n]));
      console.log(`Merchants   ${state.merchants.map((m) => names[m] ?? m).join(", ") || "none"}`);
      for (const c of state.merchantCaps) {
        const left = c.lovelace - c.spentThisPeriod;
        console.log(`  ${(names[c.merchant] ?? c.merchant).padEnd(10)} at most ${ada(c.lovelace)} tADA per period, ${ada(left)} left`);
      }
      for (const w of state.hours) console.log(`Hours       pays only ${w.fromHour}:00 to ${w.toHour}:00 UTC`);
      if (state.payCount) console.log(`Payments    ${state.payCount.countThisPeriod} of ${state.payCount.max} this period`);
      if (state.expiresAt !== null) console.log(`Agent key   expires ${new Date(state.expiresAt).toISOString()}`);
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
      if (clause) throw new UlyssesError(clause, `This payment would be refused even with an owner: "${clause}" clause.`);
      const request = await requestApproval(ctx, {
        agent: agent.wallet,
        agentKeyHash: agent.keyHash,
        rules: record.rules,
        to,
        lovelace,
      });
      const id = request.id;
      if (queue) {
        await queue.postRequest({ wallet: walletAddress, tx: request.partialTx });
        savePending(loadPending().filter((x) => x.id !== id));
      }
      console.log(`Approval requested: ${id} (${ada(lovelace)} tADA to ${target}). Valid for at most 30 minutes.`);
      if (endpoints.app) console.log(`The owner reviews and signs it at: ${approvalLink(endpoints.app, walletAddress, request.partialTx)}`);
      console.log(`Or from this terminal: just -f off-chain/Justfile approve ${id}`);
      console.log("Any other payment from the wallet before that cancels this request.");
      return;
    }
    case "pending": {
      const pending = await pendingRequests();
      if (!pending.length) return console.log("No payments waiting for approval.");
      const names = Object.fromEntries(Object.entries(record.merchants).map(([n, a]) => [a, n]));
      for (const p of pending) {
        // Read from the transaction's bytes, not from what the requester says.
        const view = await viewTx(p.partialTx);
        const paid = view.outputs.filter((o) => o.address !== walletAddress && !o.hasDatum && names[o.address]);
        const what = paid.map((o) => `${ada(o.lovelace)} tADA to ${names[o.address]}`).join(", ") || "no listed merchant";
        console.log(`${p.id}  ${what}${p.note ? `  (agent's note, unverified: ${p.note})` : ""}`);
      }
      return;
    }
    case "approve": {
      const pending = await pendingRequests();
      const p = pending.find((x) => x.id === args[0] || x.fullId === args[0]);
      if (!p) throw new Error(`No pending approval ${args[0] ?? ""}. See: just -f off-chain/Justfile pending`);
      const owner = await walletFromMnemonic(words("OWNER_MNEMONIC"), provider, env.networkId);
      const view = await viewTx(p.partialTx);
      if (!view.requiredSigners.includes(deserializeAddress(owner.address).pubKeyHash)) {
        throw new Error("OWNER_MNEMONIC is not an owner this payment was requested from.");
      }
      console.log(`Signing ${view.hash}:`);
      for (const o of view.outputs) console.log(`  ${ada(o.lovelace).padStart(12)} tADA to ${o.address}`);
      const signed = await owner.wallet.signTx(p.partialTx, true);
      const txHash = await provider.submitTx(signed);
      if (queue) await queue.removeRequest(walletAddress, p.fullId);
      else savePending(loadPending().filter((x) => x.id !== p.id));
      console.log(`Approved and sent ${txHash}, waiting for confirmation...`);
      await waitForTx(provider, txHash);
      console.log(`Confirmed: https://preprod.cardanoscan.io/transaction/${txHash}`);
      return;
    }
    case "reject": {
      const pending = await pendingRequests();
      const p = pending.find((x) => x.id === args[0] || x.fullId === args[0]);
      if (!p) throw new Error(`No pending approval ${args[0] ?? ""}`);
      if (queue) await queue.removeRequest(walletAddress, p.fullId);
      else savePending(loadPending().filter((x) => x.id !== p.id));
      console.log(`Rejected ${p.id}. Without the owner's signature that transaction can never be submitted.`);
      return;
    }
    case "agent-freeze": {
      // The agent stops itself: no owner involved, and it cannot undo it.
      const agent = await walletFromMnemonic(words("AGENT_MNEMONIC"), provider, env.networkId);
      await send(await buildAgentFreeze(ctx, { agent: agent.wallet, agentKeyHash: agent.keyHash }));
      console.log("Frozen by the agent. Only an owner can unfreeze: just -f off-chain/Justfile unfreeze");
      return;
    }
    case "rules": {
      const rules = await activeRules(ctx);
      for (const r of rules) console.log(JSON.stringify(r));
      return;
    }
    case "freeze":
      return updateRules((rules) => [...rules, { kind: "merchants", merchants: [] }]);
    case "unfreeze":
      return updateRules((rules) => rules.filter((r) => !(r.kind === "merchants" && r.merchants.length === 0)));
    case "cap": {
      const value = Number(args[0]);
      if (!record.deployment.capMenuAda.includes(value)) {
        throw new Error(`The cap must be one of ${record.deployment.capMenuAda.join(", ")} tADA`);
      }
      return updateRules((rules) => [...rules.filter((r) => r.kind !== "cap"), { kind: "cap", ada: value }]);
    }
    case "close": {
      const owner = await walletFromMnemonic(words("OWNER_MNEMONIC"), provider, env.networkId);
      await send(await buildClose(ctx, { owner: owner.wallet, ownerKeyHash: owner.keyHash, rules: record.rules }));
      return;
    }
    default:
      console.log(
        "Commands: status | pay <merchant> <ada> | request <merchant> <ada> | pending | approve <id> | reject <id> | freeze | unfreeze | agent-freeze | cap <ada> | close",
      );
  }
}

main().catch((err) => {
  if (err instanceof UlyssesError) {
    console.error(`Rejected (${err.reason}): ${err.message}`);
    const cause = err.cause instanceof Error ? err.cause.message : "";
    if (cause) console.error(`  ${cause.split("\n")[0]}`);
  } else {
    console.error(err instanceof Error ? err.message : err);
  }
  process.exit(1);
});
