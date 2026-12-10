/**
 * Leash from the terminal.
 *
 *   just -f off-chain/Justfile status
 *   just -f off-chain/Justfile pay <merchant name or address> <ada>     (AGENT_MNEMONIC)
 *   just -f off-chain/Justfile freeze | unfreeze                         (OWNER_MNEMONIC)
 *   just -f off-chain/Justfile cap <ada>                                 (OWNER_MNEMONIC)
 *   just -f off-chain/Justfile close                                     (OWNER_MNEMONIC)
 *
 * Reads the wallet from deployments/<network>.json and the keys from
 * off-chain/.env.local. The agent key can only pay within the rules; the
 * owner key changes rules within the factory limits.
 */
import {
  buildClose,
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

  const updateRules = async (to: Rule[]) => {
    const owner = await walletFromMnemonic(words("OWNER_MNEMONIC"), provider, env.networkId);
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
      if (clause) console.log(`Precheck: this payment breaks the "${clause}" clause. Sending it anyway to show the chain refuses it.`);
      await send(await buildPay(ctx, { agent: agent.wallet, agentKeyHash: agent.keyHash, rules: record.rules, to, lovelace }));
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
      console.log("Commands: status | pay <merchant> <ada> | freeze | unfreeze | cap <ada> | close");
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
