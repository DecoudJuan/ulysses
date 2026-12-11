/**
 * Ulysses end to end on a Yaci devnet: create a wallet, pay within the rules, and
 * try every attack from spec/ulysses.md §7 that needs a real ledger. Runs under
 * `just test` (the devnet component starts and stops the devnet).
 */
import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { type BuiltTx, deserializeAddress, MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { resolveNetwork, waitForTx } from "../node.js";
import { buildApplyAgent, buildProposeAgent, readAgentKey } from "./agent-key.js";
import { deployUlysses, deployProtocol } from "./deploy.js";
import type { UlyssesConfig, Rule } from "./scripts.js";
import {
  activeRules,
  buildAgentFreeze,
  buildClose,
  buildDeposit,
  buildPay,
  buildUpdateRules,
  type UlyssesContext,
  readWallet,
} from "./wallet.js";

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const ADA = 1_000_000n;

async function lovelaceAt(provider: YaciProvider, address: string): Promise<bigint> {
  return (await provider.fetchAddressUTxOs(address))
    .flatMap((u) => u.output.amount)
    .filter((a) => a.unit === "lovelace")
    .reduce((sum, a) => sum + BigInt(a.quantity), 0n);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function newWallet(provider: YaciProvider, topupAda?: string) {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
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
  return { wallet, address, keyHash: deserializeAddress(address).pubKeyHash, words };
}

(canRun ? describe : describe.skip)("Ulysses on a Yaci devnet", () => {
  it("pays within the rules and rejects every attack", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const owner = await newWallet(provider, "1000");
    const agent = await newWallet(provider, "100");
    const merchant = await newWallet(provider);
    const attacker = await newWallet(provider);
    const recovery = await newWallet(provider);
    const treasury = await newWallet(provider, "100");

    const network = await resolveNetwork(
      {
        network: "preprod",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
      },
      provider,
    );

    const send = async (built: BuiltTx) => {
      await built.sign();
      try {
        await built.submit();
      } catch (err) {
        const chain: unknown[] = [];
        for (let e: any = err; e && chain.length < 6; e = e.cause) chain.push(e.message ?? e);
        throw new Error(`submit failed: ${JSON.stringify(chain, null, 1)}`);
      }
      await waitForTx(provider, built.txHash);
      return built.txHash;
    };

    const protocol = await deployProtocol({
      provider,
      network,
      networkId: 0,
      treasury: treasury.wallet,
      treasuryKeyHash: treasury.keyHash,
      fee: { bps: 30, minLovelace: 1_000_000, address: treasury.address },
      applyDelayMs: 0,
      send,
    });
    const treasuryBefore = await lovelaceAt(provider, treasury.address);

    // Payment windows around the current UTC hour: one open for the whole test,
    // one closed for the whole test.
    const hour = new Date().getUTCHours();
    const open = { fromHour: (hour + 23) % 24, toHour: (hour + 2) % 24 };
    const closed = { fromHour: (hour + 4) % 24, toHour: (hour + 6) % 24 };
    const openHours: Rule = { kind: "hours", ...open };
    const closedHours: Rule = { kind: "hours", ...closed };

    const config: UlyssesConfig = {
      hoursMenu: [open, closed],
      paymentCountMenu: [2, 5],
      protocol,
      owners: [owner.keyHash],
      ownerThreshold: 1,
      agentKeyHash: agent.keyHash,
      recoveryAddress: recovery.address,
      capMenuAda: [5, 10, 20, 40, 80],
      bigPaymentMenuAda: [3, 10],
      intervalMs: 86_400_000,
      applyDelayMs: 0,
    };
    const cap20: Rule = { kind: "cap", ada: 20 };
    const shops: Rule = { kind: "merchants", merchants: [merchant.address] };
    const fee: Rule = { kind: "fee" };
    let rules: Rule[] = [cap20, shops, fee];

    const deployment = await deployUlysses({
      provider,
      network,
      networkId: 0,
      owner: owner.wallet,
      config,
      rules,
      depositLovelace: 50n * ADA,
      send,
    });
    const ctx: UlyssesContext = { provider, network, deployment };

    const pay = (to: string, ada: bigint) =>
      buildPay(ctx, { agent: agent.wallet, agentKeyHash: agent.keyHash, rules, to, lovelace: ada * ADA });

    // Honest payment within the rules.
    await send(await pay(merchant.address, 5n));
    let state = await readWallet(ctx, rules);
    // Any client can rebuild the rules from the chain alone (issue #15).
    const strip = (r: Rule) => JSON.stringify(r.kind === "merchants" ? { kind: r.kind, merchants: r.merchants } : r);
    expect((await activeRules(ctx)).map(strip).sort()).toEqual(rules.map(strip).sort());

    // F3: only an owner can deposit (no-op or junk deposits would block the wallet).
    await expect(buildDeposit(ctx, { payer: agent.wallet, lovelace: 2n * ADA })).rejects.toThrow();
    expect(state.cap?.spentThisPeriod).toBe(5n * ADA);
    expect(state.merchants).toEqual([merchant.address]);
    // The protocol fee (minimum 1 tADA) reached the treasury.
    expect((await lovelaceAt(provider, treasury.address)) - treasuryBefore).toBe(1n * ADA);
    // The owner cannot drop the protocol fee.
    await expect(
      buildUpdateRules(ctx, { owner: owner.wallet, from: rules, to: [cap20, shops] }),
    ).rejects.toThrow();

    // A1: prompt injection, pay an unlisted address.
    await expect(pay(attacker.address, 5n)).rejects.toMatchObject({ reason: "merchant" });
    // A2: the agent pays itself.
    await expect(pay(agent.address, 5n)).rejects.toMatchObject({ reason: "self" });
    // A3: over the period cap (5 already spent + 16 > 20).
    await expect(pay(merchant.address, 16n)).rejects.toMatchObject({ reason: "cap" });

    // A12: the agent tries to change its own rules.
    await expect(
      buildUpdateRules(ctx, { owner: agent.wallet, ownerKeyHash: agent.keyHash, from: rules, to: [cap20] }),
    ).rejects.toThrow();

    // Freeze: the owner adds an empty merchant list; nothing can leave.
    const frozen: Rule = { kind: "merchants", merchants: [] };
    await send(await buildUpdateRules(ctx, { owner: owner.wallet, from: rules, to: [...rules, frozen] }));
    rules = [...rules, frozen];
    expect((await readWallet(ctx, rules)).frozen).toBe(true);
    await expect(pay(merchant.address, 1n)).rejects.toMatchObject({ reason: "frozen" });

    // Unfreeze, and pay again.
    await send(await buildUpdateRules(ctx, { owner: owner.wallet, from: rules, to: [cap20, shops, fee] }));
    rules = [cap20, shops, fee];
    await send(await pay(merchant.address, 2n));

    // The agent freezes the wallet itself, with no owner (it can only tighten).
    // A36: a key that is not the wallet's agent cannot.
    await expect(
      buildAgentFreeze(ctx, { agent: treasury.wallet, agentKeyHash: treasury.keyHash }),
    ).rejects.toThrow();
    await send(await buildAgentFreeze(ctx, { agent: agent.wallet, agentKeyHash: agent.keyHash }));
    expect((await readWallet(ctx)).frozen).toBe(true);
    await expect(pay(merchant.address, 1n)).rejects.toMatchObject({ reason: "frozen" });
    await expect(
      buildAgentFreeze(ctx, { agent: agent.wallet, agentKeyHash: agent.keyHash }),
    ).rejects.toMatchObject({ reason: "frozen" });
    // A38: the agent cannot undo its own freeze; the owner can.
    await expect(
      buildUpdateRules(ctx, { owner: agent.wallet, ownerKeyHash: agent.keyHash, to: [cap20, shops, fee] }),
    ).rejects.toThrow();
    await send(await buildUpdateRules(ctx, { owner: owner.wallet, to: [cap20, shops, fee] }));
    expect((await readWallet(ctx)).frozen).toBe(false);

    // A13 / A17: a stolen owner key raises the cap to 1000 or drops every cap.
    await expect(
      buildUpdateRules(ctx, { owner: owner.wallet, from: rules, to: [{ kind: "cap", ada: 1000 }, shops, fee] }),
    ).rejects.toThrow();
    await expect(buildUpdateRules(ctx, { owner: owner.wallet, from: rules, to: [shops, fee] })).rejects.toThrow();
    // Swapping a cap that already spent this period would reset its budget.
    await expect(
      buildUpdateRules(ctx, { owner: owner.wallet, from: rules, to: [{ kind: "cap", ada: 40 }, shops, fee] }),
    ).rejects.toThrow();

    // Big payments: with the approval clause, over 3 tADA needs an owner (A22 / I12).
    const approval: Rule = { kind: "bigPayment", thresholdAda: 3 };
    await send(await buildUpdateRules(ctx, { owner: owner.wallet, from: rules, to: [...rules, approval] }));
    rules = [...rules, approval];
    await expect(pay(merchant.address, 4n)).rejects.toMatchObject({ reason: "approval" });
    const big = await buildPay(ctx, {
      agent: agent.wallet,
      agentKeyHash: agent.keyHash,
      rules,
      to: merchant.address,
      lovelace: 4n * ADA,
      extraSigners: [owner.keyHash],
    });
    await big.sign();
    // The agent alone cannot submit it: the owner's witness is missing.
    expect(big.missing.length).toBeGreaterThan(0);
    const cosigned = await owner.wallet.signTx(big.partialTx, true);
    // Submitted through the agent wallet so its UTxO cache is cleared.
    const bigHash = await agent.wallet.submitTx(cosigned);
    await waitForTx(provider, bigHash);
    // Small payments still go through with the agent's key alone.
    await send(await pay(merchant.address, 1n));

    // Per-payment cap (library lovelace_spending_limit) and per-merchant cap
    // (merchant_cap), added by the owner within the factory menus.
    const perPayment: Rule = { kind: "paymentCap", ada: 2 };
    const perMerchant: Rule = { kind: "merchantCaps", caps: [{ merchant: merchant.address, ada: 4 }] };
    await send(
      await buildUpdateRules(ctx, { owner: owner.wallet, from: rules, to: [...rules, perPayment, perMerchant] }),
    );
    rules = [...rules, perPayment, perMerchant];
    state = await readWallet(ctx, rules);
    expect(state.paymentCap).toBe(2n * ADA);
    expect(state.merchantCaps).toEqual([{ merchant: merchant.address, lovelace: 4n * ADA, spentThisPeriod: 0n }]);
    // A53: one payment over the per-payment cap.
    await expect(pay(merchant.address, 3n)).rejects.toMatchObject({ reason: "paymentCap" });
    // Within both: the merchant's budget fills up across payments.
    await send(await pay(merchant.address, 2n));
    await send(await pay(merchant.address, 2n));
    expect((await readWallet(ctx, rules)).merchantCaps[0]!.spentThisPeriod).toBe(4n * ADA);
    // A48: the merchant already received its 4 tADA this period.
    await expect(pay(merchant.address, 1n)).rejects.toMatchObject({ reason: "merchantCap" });
    // A53: the agent cannot drop either rule.
    await expect(
      buildUpdateRules(ctx, { owner: agent.wallet, ownerKeyHash: agent.keyHash, to: [cap20, shops, fee, approval] }),
    ).rejects.toThrow();
    // The owner takes them off again for the rest of this test.
    await send(await buildUpdateRules(ctx, { owner: owner.wallet, to: [cap20, shops, fee, approval] }));
    rules = [cap20, shops, fee, approval];

    // §10 to §12: payment hours, payments per period and the agent key expiry,
    // added by the owner within the factory menus. Every honest payment passes
    // all three.
    const twice: Rule = { kind: "payCount", max: 2 };
    const tomorrow: Rule = { kind: "expiry", untilMs: Date.now() + 86_400_000 };
    await send(
      await buildUpdateRules(ctx, { owner: owner.wallet, to: [...rules, openHours, twice, tomorrow] }),
    );
    state = await readWallet(ctx);
    expect(state.hours).toEqual([open]);
    expect(state.payCount).toEqual({ max: 2, countThisPeriod: 0 });
    expect(state.expiresAt).toBe((tomorrow as { untilMs: number }).untilMs);
    await send(await pay(merchant.address, 1n));
    await send(await pay(merchant.address, 1n));
    expect((await readWallet(ctx)).payCount).toEqual({ max: 2, countThisPeriod: 2 });
    // A57: a third payment in the period.
    await expect(pay(merchant.address, 1n)).rejects.toMatchObject({ reason: "payCount" });
    // A63: the agent cannot drop any of them.
    await expect(
      buildUpdateRules(ctx, { owner: agent.wallet, ownerKeyHash: agent.keyHash, to: [...rules, openHours, tomorrow] }),
    ).rejects.toThrow();
    // A54: outside the hours (the owner swaps the window for a closed one).
    await send(await buildUpdateRules(ctx, { owner: owner.wallet, to: [...rules, closedHours, tomorrow] }));
    await expect(pay(merchant.address, 1n)).rejects.toMatchObject({ reason: "hours" });
    // A60: after the expiry (the owner moves it to a date already past: the other slot).
    const expired: Rule = { kind: "expiry", untilMs: Date.now() - 3_600_000 };
    await send(await buildUpdateRules(ctx, { owner: owner.wallet, to: [...rules, expired] }));
    state = await readWallet(ctx);
    expect(state.rules.find((r) => r.rule?.kind === "expiry")?.rule).toMatchObject({ slot: 1 });
    await expect(pay(merchant.address, 1n)).rejects.toMatchObject({ reason: "expired" });
    // The owner renews the agent: without the expiry it pays again (below).
    await send(await buildUpdateRules(ctx, { owner: owner.wallet, to: rules }));

    // A10: rotate the agent key; the old key can no longer pay.
    const newAgent = await newWallet(provider, "50");
    const proposal = await buildProposeAgent(ctx, { owner: owner.wallet, members: [newAgent.keyHash] });
    await send(proposal.built);
    while (Date.now() < proposal.applyAfter + 3_000) await wait(2_000);
    await send(await buildApplyAgent(ctx, { owner: owner.wallet }));
    expect((await readAgentKey(ctx)).current.members).toEqual([newAgent.keyHash]);
    await expect(pay(merchant.address, 1n)).rejects.toThrow();
    await send(
      await buildPay(ctx, {
        agent: newAgent.wallet,
        agentKeyHash: newAgent.keyHash,
        rules,
        to: merchant.address,
        lovelace: 1n * ADA,
      }),
    );

    // A14: close and take everything elsewhere.
    await expect(buildClose(ctx, { owner: owner.wallet, rules, to: attacker.address })).rejects.toThrow();

    // The owner closes towards the recovery address.
    state = await readWallet(ctx, rules);
    await send(await buildClose(ctx, { owner: owner.wallet, rules }));
    const recovered = (await provider.fetchAddressUTxOs(recovery.address))
      .flatMap((u) => u.output.amount)
      .filter((a) => a.unit === "lovelace")
      .reduce((sum, a) => sum + BigInt(a.quantity), 0n);
    expect(recovered).toBeGreaterThanOrEqual(state.lovelace);
  }, 900_000);
});
