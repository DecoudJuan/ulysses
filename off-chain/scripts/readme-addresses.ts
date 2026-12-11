/**
 * Rewrite the "Preprod deployment" table of the README from
 * deployments/preprod.json, so the addresses in the docs are the deployed ones.
 * Every hash is recomputed from the record: nothing is copied by hand.
 *
 *   npx tsx scripts/readme-addresses.ts
 */
import { readFileSync, writeFileSync } from "node:fs";

import { type Rule, ulyssesScripts } from "../src/ulysses/index.js";
import type { DeploymentRecord } from "../src/node.js";

const START = "<!-- addresses:start -->";
const END = "<!-- addresses:end -->";
const record = JSON.parse(readFileSync("../deployments/preprod.json", "utf8")) as DeploymentRecord & { deployedAt?: string };
const d = record.deployment;
const s = ulyssesScripts(d);
const hours = d.intervalMs / 3_600_000;
const period = hours === 1 ? "hour" : hours === 24 ? "day" : `${hours} hours`;
const names = Object.fromEntries(Object.entries(record.merchants).map(([n, a]) => [a, n]));

const address = (a: string) =>
  `[${a.slice(0, 20)}…${a.slice(-6)}](https://preprod.cardanoscan.io/address/${a})`;
const describe = (r: Rule): string => {
  switch (r.kind) {
    case "cap":
      return `Cap ${r.ada} tADA per ${period}`;
    case "merchants":
      return `Merchants, slot ${r.slot} (${r.merchants.map((m) => names[m] ?? m.slice(0, 16)).join(", ") || "empty: frozen"})`;
    case "bigPayment":
      return `Approval above ${r.thresholdAda} tADA`;
    case "paymentCap":
      return `At most ${r.ada} tADA per payment`;
    case "merchantCaps":
      return `Per-merchant caps, slot ${r.slot} (${r.caps.map((c) => `${names[c.merchant] ?? c.merchant.slice(0, 16)} ${c.ada} tADA`).join(", ")} per ${period})`;
    case "hours":
      return `Pays only ${r.fromHour}:00 to ${r.toHour}:00 UTC`;
    case "payCount":
      return `At most ${r.max} payments per ${period}`;
    case "expiry":
      return `Agent key expires ${new Date(r.untilMs).toISOString()}, slot ${r.slot}`;
    case "fee":
      return `Protocol fee (${(d.protocol!.fee.bps / 100).toFixed(1)} %, min ${d.protocol!.fee.minLovelace / 1e6} tADA)`;
  }
};

const rows: [string, string, string][] = [
  ["Ulysses wallet (smart wallet)", address(s.walletAddress), s.walletHash],
  ["Wallet config (Settings)", address(s.settingsAddress), s.settingsPolicy],
  ["Factory limits + reference scripts (`ulysses_limits`)", address(s.limitsAddress), s.limitsPolicy],
  ["`ulysses_admin`", "", s.adminHash],
  ["`owner_deposit` (depositor rule)", "", s.depositHash],
  ...record.rules.map((r): [string, string, string] => [`Active rule: ${describe(r)}`, "", s.ruleHash(r)]),
  ...s.capMenu.map((c): [string, string, string] => [
    `Cap menu: ${c.ada} tADA per ${period} (library \`lovelace_spending_period_limit\`)`,
    "",
    c.hash,
  ]),
  ...s.merchantSlots.map((m): [string, string, string] => [
    `Rule menu: merchant slot ${m.slot} (the agent may add it empty, to freeze)`,
    "",
    m.hash,
  ]),
  ...s.bigPaymentMenu.map((b): [string, string, string] => [`Rule menu: approval above ${b.ada} tADA`, "", b.hash]),
  ...s.paymentCapMenu.map((c): [string, string, string] => [
    `Rule menu: at most ${c.ada} tADA per payment (library \`lovelace_spending_limit\`)`,
    "",
    c.hash,
  ]),
  ...s.merchantCapSlots.map((m): [string, string, string] => [
    `Rule menu: per-merchant caps, slot ${m.slot} (\`merchant_cap\`)`,
    "",
    m.hash,
  ]),
  ...s.hoursMenu.map((h): [string, string, string] => [
    `Rule menu: pays only ${h.fromHour}:00 to ${h.toHour}:00 UTC (\`payment_hours\`)`,
    "",
    h.hash,
  ]),
  ...s.paymentCountMenu.map((c): [string, string, string] => [
    `Rule menu: at most ${c.max} payments per ${period} (\`payment_count\`)`,
    "",
    c.hash,
  ]),
  ...s.expirySlots.map((e): [string, string, string] => [
    `Rule menu: agent key expiry, slot ${e.slot} (\`agent_expiry\`)`,
    "",
    e.hash,
  ]),
];

const table = [
  START,
  `Deployed on ${(record.deployedAt ?? new Date().toISOString()).slice(0, 10)} with \`just -f off-chain/Justfile deploy-preprod\`. Full record: [\`deployments/preprod.json\`](deployments/preprod.json). This table is written by \`just -f off-chain/Justfile readme-addresses\`.`,
  "",
  "| Component | Address | Script hash / policy id |",
  "|---|---|---|",
  ...rows.map(([what, where, hash]) => `| ${what} | ${where} | \`${hash}\` |`),
  END,
].join("\n");

const path = "../README.md";
const readme = readFileSync(path, "utf8");
const a = readme.indexOf(START);
const b = readme.indexOf(END);
if (a < 0 || b < 0) throw new Error(`README.md has no ${START} … ${END} block`);
writeFileSync(path, readme.slice(0, a) + table + readme.slice(b + END.length));
console.log(`README table rewritten: wallet ${s.walletAddress}`);
