import type { BrowserWallet } from "@meshsdk/core";
import { queueClient } from "ulysses-off-chain";
import { appendHistory } from "../lib/history";
import { servicesBaseUrl } from "./executeUlyssesTool";

/** Anything that can broadcast a signed tx — an agent's MeshWallet or the bare chain provider. */
export interface TxSubmitter {
  submitTx(tx: string): Promise<string>;
}

/**
 * Co-sign with Lace and submit a pending big payment — the one path shared
 * by RulesPane's inline card and the standalone approval page (#34). The tx
 * is already fully witnessed after Lace co-signs, so submitting needs no
 * agent key — a standalone page can broadcast it straight through the chain
 * provider. If the request was posted to the server queue, it's removed
 * there too: single use, same as a CLI `approve`.
 */
export async function approveQueuedPayment(opts: {
  tx: string;
  to: string;
  lovelace: bigint;
  queueId?: string;
  walletAddress: string;
  ownerWallet: BrowserWallet;
  submitter: TxSubmitter;
}): Promise<string> {
  const cosigned = await opts.ownerWallet.signTx(opts.tx, true);
  const txHash = await opts.submitter.submitTx(cosigned);
  appendHistory({
    id: txHash,
    at: Date.now(),
    kind: "accepted",
    to: opts.to,
    lovelace: opts.lovelace,
    txHash,
    confirmation: "sent",
  });
  if (opts.queueId) {
    try {
      await queueClient(servicesBaseUrl()).removeRequest(opts.walletAddress, opts.queueId);
    } catch (err) {
      console.error("ulysses: could not remove the approved request from the queue:", err);
    }
  }
  return txHash;
}

/** Reject a pending big payment without signing it. */
export async function rejectQueuedPayment(opts: {
  to: string;
  lovelace: bigint;
  queueId?: string;
  walletAddress: string;
  /** It expired unsigned: nobody rejected it, so it stays out of the history. */
  expired?: boolean;
}): Promise<void> {
  if (!opts.expired) appendHistory({
    id: `rejowner-${Date.now().toString(16)}`,
    at: Date.now(),
    kind: "rejected-by-owner",
    to: opts.to,
    lovelace: opts.lovelace,
  });
  if (opts.queueId) {
    try {
      await queueClient(servicesBaseUrl()).removeRequest(opts.walletAddress, opts.queueId);
    } catch (err) {
      console.error("ulysses: could not remove the rejected request from the queue:", err);
    }
  }
}
