/**
 * Execution cost of a payment as clauses are added (spec A21). Adds one rule at a
 * time to a devnet wallet, pays 1 tADA after each step and records the
 * transaction's execution units, size and fee, until a payment no longer fits.
 * The table is printed; docs/costs.md keeps the measured numbers.
 */
import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { type BuiltTx, deserializeAddress, MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { resolveNetwork, waitForTx } from "../node.js";
import { deployUlysses, deployProtocol } from "./deploy.js";
import { publishReferenceScripts } from "./refs.js";
import { ulyssesScripts, type UlyssesConfig, type Rule } from "./scripts.js";
import { buildPay, buildUpdateRules, type UlyssesContext } from "./wallet.js";

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}
const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
// Opt-in: it deploys a wallet and adds clauses one by one (about 3 minutes).
const canRun = indexerUrl !== "" && hasBundledBlueprint() && process.env.ULYSSES_MEASURE_COSTS === "1";
const ADA = 1_000_000n;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Conway mainnet/preprod limits per transaction. */
const MAX_MEM = 14_000_000;
const MAX_STEPS = 10_000_000_000;

async function newWallet(provider: YaciProvider, topupAda?: string) {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  if (topupAda) {
    // The faucet of a fresh devnet can refuse the first calls; retry.
    const topup = async (ada: string) => {
      for (let i = 0; ; i++) {
        try {
          return await provider.addressTopup(address, ada);
        } catch (err) {
          if (i >= 10) throw err;
          await wait(3000);
        }
      }
    };
    await topup("10");
    await topup(topupAda);
    for (let i = 0; i < 60 && (await provider.fetchAddressUTxOs(address)).length < 2; i++) await wait(1000);
  }
  return { wallet, address, keyHash: deserializeAddress(address).pubKeyHash };
}

function units(built: BuiltTx): { mem: number; steps: number } {
  const ex = built.exUnits as unknown as { mem?: number | bigint; steps?: number | bigint } | undefined;
  if (ex && ex.mem !== undefined) return { mem: Number(ex.mem), steps: Number(ex.steps ?? 0) };
  const total = { mem: 0, steps: 0 };
  for (const r of built.redeemers as unknown as { exUnits?: { mem: number | bigint; steps: number | bigint } }[]) {
    total.mem += Number(r.exUnits?.mem ?? 0);
    total.steps += Number(r.exUnits?.steps ?? 0);
  }
  return total;
}

(canRun ? describe : describe.skip)("Ulysses payment cost per number of clauses", () => {
  it("measures execution units until a payment no longer fits", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const owner = await newWallet(provider, "5000");
    const agent = await newWallet(provider, "500");
    const treasury = await newWallet(provider, "50");
    const merchant = await newWallet(provider);
    const others = await Promise.all(Array.from({ length: 12 }, () => newWallet(provider)));
    const network = await resolveNetwork(
      { network: "preprod", networkId: 0, provider: { kind: "yaci", url: indexerUrl, adminUrl } },
      provider,
    );
    const send = async (built: BuiltTx) => {
      await built.sign();
      await built.submit();
      await waitForTx(provider, built.txHash);
      return built.txHash;
    };

    const protocol = await deployProtocol({
      provider, network, networkId: 0, treasury: treasury.wallet, treasuryKeyHash: treasury.keyHash,
      fee: { bps: 30, minLovelace: 1_000_000, address: treasury.address }, applyDelayMs: 0, send,
    });
    const config: UlyssesConfig = {
      protocol, owners: [owner.keyHash], ownerThreshold: 1, agentKeyHash: agent.keyHash,
      recoveryAddress: owner.address, capMenuAda: [100, 200, 400, 800, 1600], intervalMs: 86_400_000, applyDelayMs: 0,
    };
    let rules: Rule[] = [{ kind: "cap", ada: 1600 }, { kind: "merchants", merchants: [merchant.address] }, { kind: "fee" }];
    const deployment = await deployUlysses({
      provider, network, networkId: 0, owner: owner.wallet, config, rules, depositLovelace: 500n * ADA, send,
    });
    const ctx: UlyssesContext = { provider, network, deployment };
    const s = ulyssesScripts(deployment);

    // Extra clauses that never block a 1 tADA payment to `merchant`.
    const extra: Rule[] = [
      { kind: "cap", ada: 800 },
      { kind: "bigPayment", thresholdAda: 10 },
      { kind: "cap", ada: 400 },
      { kind: "bigPayment", thresholdAda: 50 },
      { kind: "bigPayment", thresholdAda: 20 },
      { kind: "cap", ada: 200 },
      { kind: "cap", ada: 100 },
      { kind: "merchants", merchants: [merchant.address, others[0]!.address] },
    ];

    const rows: string[] = ["| clauses | memory | cpu steps | % of max memory | % of max cpu | tx size (bytes) | fee (tADA) |", "|---|---|---|---|---|---|---|"];
    let maxFit = 0;
    // The measurement goes past the app limit on purpose.
    for (let i = 0; i <= extra.length; i++) {
      let built: BuiltTx;
      try {
        built = await buildPay(ctx, { agent: agent.wallet, agentKeyHash: agent.keyHash, rules, to: merchant.address, lovelace: 1n * ADA });
      } catch (err) {
        rows.push(`| ${rules.length} | does not fit | | | | | |`);
        break;
      }
      const u = units(built);
      rows.push(
        `| ${rules.length} | ${u.mem.toLocaleString("en-US")} | ${u.steps.toLocaleString("en-US")} | ${((100 * u.mem) / MAX_MEM).toFixed(1)} % | ${((100 * u.steps) / MAX_STEPS).toFixed(1)} % | ${built.tx.length / 2} | ${(Number(built.fee) / 1e6).toFixed(3)} |`,
      );
      await send(built);
      maxFit = rules.length;
      const next = extra[i];
      if (!next) break;
      await publishReferenceScripts(ctx, { payer: owner.wallet, address: s.limitsAddress, scripts: [s.ruleScript(next)], send });
      await send(await buildUpdateRules(ctx, { owner: owner.wallet, from: rules, to: [...rules, next], overClauseLimit: true }));
      rules = [...rules, next];
    }
    console.log(`\n${rows.join("\n")}\n\nLargest number of clauses that fit: ${maxFit}\n`);
    expect(maxFit).toBeGreaterThanOrEqual(3);
  }, 1_800_000);
});
