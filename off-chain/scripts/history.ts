/**
 * The last transactions of the demo wallet, read from the chain.
 *
 *   npx tsx scripts/history.ts [how many, default 8]
 */
import { type UlyssesContext, walletHistory } from "../src/ulysses/index.js";
import { createProvider, loadDeploymentRecord, loadEnv, resolveNetwork } from "../src/node.js";

const env = loadEnv();
const provider = createProvider(env.provider);
const record = loadDeploymentRecord(env.network);
const ctx: UlyssesContext = { provider, network: await resolveNetwork(env, provider), deployment: record.deployment };
const names = Object.fromEntries(Object.entries(record.merchants).map(([n, a]) => [a, n]));

for (const e of await walletHistory(ctx, Number(process.argv[2] ?? 8))) {
  const when = e.time ? new Date(e.time).toISOString() : "time unknown        ";
  const what =
    e.kind === "payment"
      ? `paid ${Number(e.lovelace) / 1e6} tADA to ${e.to ? (names[e.to] ?? e.to) : "an address"}`
      : e.kind === "deposit"
        ? `deposit of ${Number(e.lovelace) / 1e6} tADA`
        : e.kind === "created"
          ? "wallet created"
          : "rules changed";
  console.log(`${when}  ${what.padEnd(28)}  ${e.txHash}`);
}
