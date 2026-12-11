/**
 * Deploy the Ulysses demo on preprod and write deployments/preprod.json.
 *
 *   ULYSSES_KEYS_FILE=<path outside the repo> FUNDER_ENV=<env file with MNEMONIC> \
 *   LACE_OWNER_ADDRESS=<addr_test1...> npx tsx scripts/deploy-preprod.ts
 *
 * - FUNDER_ENV holds the MNEMONIC of the wallet that funds everything. It is
 *   also the recovery address of the demo wallet.
 * - ULYSSES_KEYS_FILE stores the mnemonics of the roles this script creates
 *   (demo owner, agent, treasury, demo merchants). It is created if missing and
 *   must never be committed. No secret is printed.
 * - LACE_OWNER_ADDRESS (optional) is added as a second owner (1 of 2), so the
 *   demo can be administered from Lace.
 *
 * Chain data comes from Koios (no key) unless DEMETER_API_KEY is set (see src/node.ts).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import {
  type BuiltTx,
  deserializeAddress,
  MeshWallet,
  output,
  TxBuilder,
} from "@meshsdk/core";
import { config as loadDotenv } from "dotenv";

import { deployUlysses, deployProtocol } from "../src/ulysses/deploy.js";
import { createProvider, type DeploymentRecord, loadEnv, servicesAt } from "../src/node.js";
import { assignSlots, ulyssesScripts, type Rule } from "../src/ulysses/scripts.js";

const ROLES = ["owner", "agent", "treasury", "merchantClima", "merchantDatos", "merchantGpu"] as const;
type Role = (typeof ROLES)[number];

function required(name: string): string {
  const value = (process.env[name] ?? "").trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function brew(): string[] {
  const brewed = MeshWallet.brew();
  return Array.isArray(brewed) ? brewed : String(brewed).split(" ");
}

async function main() {
  loadDotenv({ path: ".env.local" });
  const keysFile = required("ULYSSES_KEYS_FILE");
  const funderEnv = loadDotenv({ path: required("FUNDER_ENV"), processEnv: {} }).parsed ?? {};
  const funderWords = (funderEnv.MNEMONIC ?? "").trim().split(/\s+/);
  if (funderWords.length < 12) throw new Error("FUNDER_ENV has no MNEMONIC");

  const keys: Record<Role, string[]> = existsSync(keysFile)
    ? JSON.parse(readFileSync(keysFile, "utf8"))
    : ({} as Record<Role, string[]>);
  for (const role of ROLES) keys[role] ??= brew();
  mkdirSync(dirname(keysFile), { recursive: true });
  writeFileSync(keysFile, JSON.stringify(keys, null, 2), { mode: 0o600 });

  const env = loadEnv();
  if (env.network !== "preprod") throw new Error("This script deploys on preprod (CARDANO_NETWORK=preprod)");
  const provider = createProvider(env.provider);
  const network = "preprod" as const;

  const wallet = async (words: string[]) => {
    const w = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
    await w.init();
    const address = await w.getChangeAddress();
    return { wallet: w, address, keyHash: deserializeAddress(address).pubKeyHash };
  };
  const funder = await wallet(funderWords);
  const w = Object.fromEntries(
    await Promise.all(ROLES.map(async (r) => [r, await wallet(keys[r])] as const)),
  ) as Record<Role, Awaited<ReturnType<typeof wallet>>>;

  const send = async (built: BuiltTx) => {
    await built.sign();
    await built.submit();
    console.log(`  sent ${built.txHash}`);
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 4000));
      const found = await provider.fetchUTxOs(built.txHash).catch(() => []);
      if (found.length > 0) return built.txHash;
    }
    throw new Error(`Transaction ${built.txHash} not seen after 6 minutes`);
  };

  // Fund the roles that pay fees (merchants only receive).
  const balance = async (address: string) =>
    (await provider.fetchAddressUTxOs(address))
      .flatMap((u) => u.output.amount)
      .filter((a) => a.unit === "lovelace")
      .reduce((s, a) => s + BigInt(a.quantity), 0n);
  const funding: [Role, bigint][] = [
    ["owner", 900_000_000n],
    ["agent", 40_000_000n],
    ["treasury", 20_000_000n],
  ];
  const needed = [];
  for (const [role, amount] of funding) {
    if ((await balance(w[role].address)) < amount / 2n) needed.push(output({ address: w[role].address, value: { lovelace: amount } }));
  }
  if (needed.length) {
    console.log(`Funding ${needed.length} role wallets from the funder`);
    await send(await new TxBuilder({ network, provider }).build(needed, { payer: funder.wallet }));
  }

  console.log("Launching the protocol fee settings");
  const protocol = await deployProtocol({
    provider,
    network,
    networkId: 0,
    treasury: w.treasury.wallet,
    treasuryKeyHash: w.treasury.keyHash,
    fee: { bps: 30, minLovelace: 1_000_000, address: w.treasury.address },
    applyDelayMs: 3_600_000,
    send,
  });

  const lace = (process.env.LACE_OWNER_ADDRESS ?? "").trim();
  const owners = [w.owner.keyHash, ...(lace ? [deserializeAddress(lace).pubKeyHash] : [])];
  const merchants = {
    "clima-api": w.merchantClima.address,
    "datos-api": w.merchantDatos.address,
    "gpu-api": w.merchantGpu.address,
  };
  const rules: Rule[] = [
    { kind: "cap", ada: 20 },
    { kind: "merchants", merchants: Object.values(merchants) },
    { kind: "bigPayment", thresholdAda: 10 },
    { kind: "paymentCap", ada: 20 },
    {
      kind: "merchantCaps",
      caps: [
        { merchant: merchants["clima-api"], ada: 10 },
        { merchant: merchants["datos-api"], ada: 10 },
        { merchant: merchants["gpu-api"], ada: 20 },
      ],
    },
    { kind: "fee" },
  ];

  console.log("Creating the demo wallet");
  const deployment = await deployUlysses({
    provider,
    network,
    networkId: 0,
    owner: w.owner.wallet,
    config: {
      owners,
      ownerThreshold: 1,
      agentKeyHash: w.agent.keyHash,
      recoveryAddress: funder.address,
      capMenuAda: [5, 10, 20, 40, 80],
      intervalMs: 3_600_000,
      applyDelayMs: 60_000,
      protocol,
    },
    rules,
    depositLovelace: 100_000_000n,
    send,
  });

  const s = ulyssesScripts(deployment);
  // Where the app and the services Worker live: from the environment, or kept
  // from the record this deploy replaces.
  const previous: Partial<DeploymentRecord> = existsSync("../deployments/preprod.json")
    ? JSON.parse(readFileSync("../deployments/preprod.json", "utf8"))
    : {};
  const app = (process.env.ULYSSES_APP_URL ?? "").trim() || previous.app;
  const servicesUrl = (process.env.ULYSSES_SERVICES_URL ?? "").trim() || previous.services?.url;
  const record = {
    network: "preprod",
    deployedAt: new Date().toISOString(),
    deployment,
    rules: assignSlots([], rules),
    merchants,
    ...(app ? { app } : {}),
    ...(servicesUrl ? { services: servicesAt(servicesUrl) } : {}),
    roles: {
      ownerAddress: w.owner.address,
      laceOwnerAddress: lace || null,
      agentAddress: w.agent.address,
      treasuryAddress: w.treasury.address,
      recoveryAddress: funder.address,
    },
    scripts: {
      walletAddress: s.walletAddress,
      walletPolicy: s.walletHash,
      settingsPolicy: s.settingsPolicy,
      settingsAddress: s.settingsAddress,
      limitsPolicy: s.limitsPolicy,
      limitsAddress: s.limitsAddress,
      ulyssesAdmin: s.adminHash,
      capMenu: s.capMenu,
      rules: assignSlots([], rules).map((r) => ({ rule: r, hash: s.ruleHash(r) })),
      ownerDeposit: s.depositHash,
      ruleMenu: [...s.merchantSlots, ...s.bigPaymentMenu, ...s.paymentCapMenu, ...s.merchantCapSlots],
      // The payment windows (UTC hours), payment counts per period and agent key expiry slots.
      hoursMenu: s.hoursMenu,
      paymentCountMenu: s.paymentCountMenu,
      expirySlots: s.expirySlots,
      // What the agent may add on its own: an empty merchant slot (a freeze).
      freezeRules: s.merchantSlots,
    },
  };
  mkdirSync("../deployments", { recursive: true });
  writeFileSync("../deployments/preprod.json", JSON.stringify(record, null, 2) + "\n");
  console.log("Wrote deployments/preprod.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
