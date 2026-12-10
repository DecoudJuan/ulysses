/**
 * Build the owner transactions a browser wallet (Lace) will be asked to sign,
 * with that wallet's address as the payer, and stop before signing. If these
 * build, the validators accept them: whatever fails later in the browser is the
 * wallet's signing, not the transaction.
 *
 *   npx tsx scripts/owner-dry-run.ts [owner address]   (default: roles.laceOwnerAddress)
 *
 * Needs no key. Sends nothing.
 */
import { deserializeAddress, type TxWallet } from "@meshsdk/core";

import { activeRules, buildUpdateRules, readWallet, type UlyssesContext, viewTx } from "../src/ulysses/index.js";
import { createProvider, loadDeploymentRecord, loadEnv, resolveNetwork } from "../src/node.js";

const env = loadEnv();
const provider = createProvider(env.provider);
const record = loadDeploymentRecord(env.network);
const ctx: UlyssesContext = { provider, network: await resolveNetwork(env, provider), deployment: record.deployment };

const address = process.argv[2] ?? record.roles.laceOwnerAddress;
if (!address) throw new Error("No owner address: pass one, or deploy with LACE_OWNER_ADDRESS.");
const keyHash = deserializeAddress(address).pubKeyHash;
const isOwner = record.deployment.owners.includes(keyHash);
console.log(`Owner     ${address.slice(0, 24)}… key hash ${keyHash} ${isOwner ? "(an owner of this wallet)" : "(NOT an owner)"}`);

const utxos = await provider.fetchAddressUTxOs(address);
const pure = utxos.filter((u) => u.output.amount.length === 1);
console.log(`UTxOs     ${utxos.length}, ${pure.length} with ADA only (a Plutus transaction needs one as collateral)`);
// A payer given as data: its address and UTxOs, no signing.
const payer = { changeAddress: address, utxos } as unknown as TxWallet;

const state = await readWallet(ctx);
const rules = await activeRules(ctx);
console.log(`Wallet    frozen: ${state.frozen}`);

const report = async (name: string, to: typeof rules) => {
  try {
    const built = await buildUpdateRules(ctx, { owner: payer, ownerKeyHash: keyHash, to });
    const view = await viewTx(built.tx);
    console.log(
      `${name.padEnd(9)} builds: ${view.size} bytes, fee ${(Number(view.fee) / 1e6).toFixed(3)} tADA, ` +
        `${view.certificates} certificate(s), ${view.withdrawals} withdrawal(s), required signer ${view.requiredSigners.join(", ")}`,
    );
  } catch (err) {
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message.split("\n")[0] : "";
    console.log(`${name.padEnd(9)} DOES NOT BUILD: ${err instanceof Error ? err.message : err} ${cause}`.slice(0, 400));
  }
};

if (state.frozen) {
  await report("Unfreeze", rules.filter((r) => !(r.kind === "merchants" && r.merchants.length === 0)));
} else {
  await report("Freeze", [...rules, { kind: "merchants", merchants: [] }]);
}
