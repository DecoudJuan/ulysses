/**
 * Wait until the demo wallet's frozen state becomes what is asked, then print
 * the transaction that did it. Used while trying owner actions from a browser
 * wallet.
 *
 *   npx tsx scripts/watch-frozen.ts <true|false> [minutes, default 8]
 */
import { readWallet, type UlyssesContext, walletHistory } from "../src/ulysses/index.js";
import { createProvider, loadDeploymentRecord, loadEnv, resolveNetwork } from "../src/node.js";

const want = process.argv[2] === "true";
const deadline = Date.now() + Number(process.argv[3] ?? 8) * 60_000;
const env = loadEnv();
const provider = createProvider(env.provider);
const record = loadDeploymentRecord(env.network);
const ctx: UlyssesContext = { provider, network: await resolveNetwork(env, provider), deployment: record.deployment };

for (;;) {
  const state = await readWallet(ctx).catch(() => null);
  if (state && state.frozen === want) {
    const [last] = await walletHistory(ctx, 1).catch(() => []);
    console.log(`frozen=${state.frozen} balance=${Number(state.lovelace) / 1e6} tADA last=${last?.kind ?? "?"} ${last?.txHash ?? ""}`);
    process.exit(0);
  }
  if (Date.now() > deadline) {
    console.log(`timeout: the wallet is still frozen=${state?.frozen}`);
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 8_000));
}
