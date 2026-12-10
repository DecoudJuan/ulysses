/**
 * Balances of the preprod demo: the wallet, its roles and the reference
 * scripts. Reads addresses from deployments/preprod.json; needs no key.
 *
 *   npx tsx scripts/balances.ts [extra address ...]
 */
import { readFileSync } from "node:fs";

import { createProvider, loadEnv } from "../src/node.js";

const env = loadEnv();
const provider = createProvider(env.provider);
const record = JSON.parse(readFileSync(`../deployments/${env.network}.json`, "utf8"));
const rows: [string, string][] = [
  ["wallet", record.scripts.walletAddress],
  ["limits + reference scripts", record.scripts.limitsAddress],
  ...Object.entries(record.roles as Record<string, string | null>).flatMap(([k, v]) => (v ? [[k, v] as [string, string]] : [])),
  ...process.argv.slice(2).map((a, i) => [`extra ${i + 1}`, a] as [string, string]),
];
for (const [name, address] of rows) {
  const utxos = await provider.fetchAddressUTxOs(address);
  const lovelace = utxos
    .flatMap((u) => u.output.amount)
    .filter((a) => a.unit === "lovelace")
    .reduce((sum, a) => sum + BigInt(a.quantity), 0n);
  console.log(`${name.padEnd(28)} ${(Number(lovelace) / 1e6).toFixed(2).padStart(10)} tADA  ${utxos.length} utxo  ${address.slice(0, 24)}…`);
}
