/**
 * Ulysses: what the wallet did, read from the chain alone.
 *
 * The wallet is one UTxO that carries one NFT, so the transactions that ever
 * held that NFT are the wallet's whole history, in order. Each entry is what
 * the wallet gained or lost in that transaction and, for a payment, who got it.
 * Only what reached a block is here: a payment the rules refuse never does.
 */
import type { Asset, UTxO } from "@meshsdk/core";

import { ULYSSES_WALLET_TOKEN_NAME, ulyssesScripts } from "./scripts.js";
import type { UlyssesContext } from "./wallet.js";

export interface HistoryEntry {
  txHash: string;
  /** Block time in ms, when the provider reports it. */
  time: number | null;
  kind: "created" | "payment" | "deposit" | "rules";
  /** Lovelace the wallet lost (payment) or gained (deposit); 0 otherwise. */
  lovelace: bigint;
  /** Who received a payment. */
  to: string | null;
}

const lovelaceOf = (amount: Asset[]) => BigInt(amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");

/** Transactions that held `unit`, newest first, from Koios or a Blockfrost-style API. */
async function tokenTxs(
  provider: UlyssesContext["provider"],
  policy: string,
  name: string,
  limit: number,
): Promise<{ txHash: string; time: number | null }[]> {
  type Row = { tx_hash?: string; block_time?: number; block_height?: number };
  let rows: Row[] | null = null;
  try {
    const koios = (await provider.get(`asset_txs?_asset_policy=${policy}&_asset_name=${name}&_history=true`)) as Row[];
    if (Array.isArray(koios) && (koios.length === 0 || koios[0]?.tx_hash)) rows = koios;
  } catch {
    // not Koios
  }
  if (!rows) {
    rows = (await provider.get(`assets/${policy}${name}/transactions?order=desc&count=${limit}`)) as Row[];
  }
  return [...rows]
    .sort((a, b) => (b.block_height ?? 0) - (a.block_height ?? 0))
    .slice(0, limit)
    .map((r) => ({ txHash: String(r.tx_hash), time: r.block_time ? r.block_time * 1000 : null }));
}

/** The last `limit` things the wallet did, newest first. */
export async function walletHistory(ctx: UlyssesContext, limit = 10): Promise<HistoryEntry[]> {
  const s = ulyssesScripts(ctx.deployment);
  // One more than asked: each entry is measured against the one before it.
  const txs = await tokenTxs(ctx.provider, s.walletHash, ULYSSES_WALLET_TOKEN_NAME, limit + 1);
  const outputs = await Promise.all(txs.map((t) => ctx.provider.fetchUTxOs(t.txHash)));
  const walletOut = (utxos: UTxO[]) =>
    utxos.find((u) => u.output.amount.some((a) => a.unit === s.walletUnit && a.quantity === "1"));

  const entries: HistoryEntry[] = [];
  for (let i = 0; i < txs.length && entries.length < limit; i++) {
    const now = walletOut(outputs[i]!);
    if (!now) continue;
    const before = outputs[i + 1] ? walletOut(outputs[i + 1]!) : undefined;
    const base = { txHash: txs[i]!.txHash, time: txs[i]!.time };
    if (!before) {
      // Either the wallet's first transaction or the edge of what was fetched.
      if (i + 1 >= txs.length && txs.length > limit) break;
      entries.push({ ...base, kind: "created", lovelace: 0n, to: null });
      continue;
    }
    const delta = lovelaceOf(now.output.amount) - lovelaceOf(before.output.amount);
    if (delta < 0n) {
      const paid = outputs[i]!.find(
        (u) => u.output.address !== s.walletAddress && !u.output.plutusData && lovelaceOf(u.output.amount) === -delta,
      );
      entries.push({ ...base, kind: "payment", lovelace: -delta, to: paid?.output.address ?? null });
    } else if (delta > 0n) entries.push({ ...base, kind: "deposit", lovelace: delta, to: null });
    else entries.push({ ...base, kind: "rules", lovelace: 0n, to: null });
  }
  return entries;
}
