/**
 * Chained payments (#40) against the deployed wallet: starts the MCP server over
 * stdio, pays clima-api 1 tADA three times back to back (each built on the one
 * before, none waiting for a block), then waits until all three are on chain.
 *
 *   npx tsx scripts/mcp-chain-smoke.ts [payments, default 3]
 *
 * Moves real (preprod) tADA: one per payment, plus fees.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { createProvider, loadEnv, waitForTx } from "../src/node.js";

const count = Number(process.argv[2] ?? 3);
const client = new Client({ name: "ulysses-chain-smoke", version: "0.0.0" });
await client.connect(
  new StdioClientTransport({
    command: "npx",
    args: ["tsx", "src/bin.ts", "mcp"],
    stderr: "inherit",
    env: process.env as Record<string, string>,
  }),
);

type Result = { content?: { text: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> };
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as Result;
  console.log(`\n> ${name} ${JSON.stringify(args)}${r.isError ? "  [refused]" : ""}\n${(r.content ?? []).map((c) => c.text).join("\n")}`);
  return r;
};

await call("ulysses_status");
const hashes: string[] = [];
const started = Date.now();
for (let i = 0; i < count; i++) {
  const t = Date.now();
  const r = await call("ulysses_pay", { merchant: "clima-api", ada: 1 });
  const hash = r.structuredContent?.txHash;
  console.log(`  (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  if (r.isError || typeof hash !== "string") break;
  hashes.push(hash);
}
console.log(`\n${hashes.length} of ${count} payments sent in ${((Date.now() - started) / 1000).toFixed(1)} s`);
await call("ulysses_status");
await client.close();

const provider = createProvider(loadEnv().provider);
for (const hash of hashes) {
  await waitForTx(provider, hash, 300_000);
  console.log(`on chain after ${((Date.now() - started) / 1000).toFixed(1)} s: ${hash}`);
}
process.exit(hashes.length === count ? 0 : 1);
