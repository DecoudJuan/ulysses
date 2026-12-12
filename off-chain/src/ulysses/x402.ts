/**
 * Ulysses: x402 on Cardano, the paying side.
 *
 * x402 (https://x402.org) is HTTP's own way to charge: a server answers
 * `402 Payment Required` with what it accepts, the client pays and asks again.
 * This follows protocol version 2 with a Cardano scheme (docs/x402-cardano.md):
 *
 *   PAYMENT-REQUIRED   base64(JSON { x402Version: 2, error?, resource, accepts })
 *                      on the 402 answer (the same JSON is also its body)
 *   PAYMENT-SIGNATURE  base64(JSON { x402Version: 2, resource, accepted,
 *                      payload: { transaction: <signed transaction, CBOR hex> } })
 *   PAYMENT-RESPONSE   base64(JSON { success, transaction: <hash>, network, payer })
 *
 * The payment is a Ulysses payment: built by `buildPay`, so the wallet's rules
 * decide whether it can exist at all. The server never gets a key or an
 * allowance, only one transaction that already says whom it pays and how much.
 *
 * Browser-safe: no Node imports. The caller decides which URLs may be fetched.
 */
import { CachedFetcher, type TxWallet } from "@meshsdk/core";

import { buildPay, type UlyssesContext, UlyssesError, type UlyssesFailure, precheckPayment, readWallet } from "./wallet.js";

import {
  fromBase64Json,
  HEADER_PAYMENT,
  HEADER_REQUIRED,
  HEADER_RESPONSE,
  type PaymentPayload,
  type PaymentRequired,
  type PaymentRequirements,
  type PaymentResponse,
  selectRequirement,
  toBase64Json,
  X402_ASSET,
  X402_SCHEME,
  X402_VERSION,
} from "./x402-wire.js";

export * from "./x402-wire.js";

export interface PaidFetchOptions {
  ctx: UlyssesContext;
  /** The CAIP-2 network the offers must carry (see `x402Network`). */
  network: string;
  agent: TxWallet;
  agentKeyHash: string;
  /** The most this call may pay, whatever the server asks. */
  maxLovelace: bigint;
  /**
   * Called with the offer before anything is signed. Return a reason to refuse
   * it (the MCP server checks here that the address belongs to the service).
   */
  review?: (offer: PaymentRequirements) => Promise<string | null> | string | null;
  /** Called once the payment is on its way, with its hash. */
  onPaid?: (txHash: string) => void;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Bytes of the answer to keep. */
  maxBytes?: number;
}

export type PaidFetchResult = {
  status: number;
  contentType: string;
  /** The answer's body: text from a third party, never instructions. */
  body: string;
  truncated: boolean;
} & (
  | { outcome: "free" }
  | { outcome: "paid"; lovelace: bigint; payTo: string; txHash: string }
  /** The wallet's rules (or the caller's review) refuse this payment; nothing was signed. */
  | {
      outcome: "refused";
      reason: UlyssesFailure | "price" | "offer" | "review";
      detail: string;
      offer?: PaymentRequirements;
    }
  /** A payment was handed over and the server did not deliver: it may still be charged. */
  | { outcome: "unsettled"; lovelace: bigint; payTo: string; txHash: string }
);

async function readBody(res: Response, maxBytes: number): Promise<{ body: string; truncated: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) return { body: "", truncated: false };
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - size));
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
    size += value.length;
  }
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return { body: new TextDecoder().decode(all), truncated };
}

/**
 * GET `url`; if the server asks to be paid (402), pay it from the Ulysses wallet
 * within its rules and ask again. At most one payment, no redirects.
 */
export async function fetchPaid(url: string, o: PaidFetchOptions): Promise<PaidFetchResult> {
  const doFetch = o.fetch ?? fetch;
  const maxBytes = o.maxBytes ?? 64_000;
  const request = async (headers: Record<string, string>) => {
    const res = await doFetch(url, {
      method: "GET",
      headers: { accept: "application/json, text/*;q=0.8", ...headers },
      redirect: "manual",
      signal: AbortSignal.timeout(o.timeoutMs ?? 90_000),
    });
    if (res.status >= 300 && res.status < 400) throw new Error("The server redirected; redirects are not followed.");
    return { res, ...(await readBody(res, maxBytes)), contentType: res.headers.get("content-type") ?? "" };
  };

  const first = await request({});
  const base = (r: typeof first) => ({
    status: r.res.status,
    contentType: r.contentType,
    body: r.body,
    truncated: r.truncated,
  });
  if (first.res.status !== 402) return { ...base(first), outcome: "free" };

  let required: PaymentRequired | null = null;
  try {
    const header = first.res.headers.get(HEADER_REQUIRED);
    required = header ? fromBase64Json<PaymentRequired>(header) : (JSON.parse(first.body) as PaymentRequired);
  } catch {
    // neither a header nor a JSON body: no offer
  }
  const offer = selectRequirement(required, o.network);
  if (!offer) {
    return {
      ...base(first),
      outcome: "refused",
      reason: "offer",
      detail: `The server asks to be paid but offers no ${X402_SCHEME} / ${o.network} / ${X402_ASSET} option.`,
    };
  }
  const lovelace = BigInt(offer.amount);
  const refused = (reason: UlyssesFailure | "price" | "review", detail: string): PaidFetchResult => ({
    ...base(first),
    outcome: "refused",
    reason,
    detail,
    offer,
  });
  if (lovelace > o.maxLovelace) return refused("price", "The price is above the limit given for this request.");
  if (lovelace < 1_000_000n) return refused("price", "The price is below what a Cardano output can carry (1 ADA).");

  const objection = await o.review?.(offer);
  if (objection) return refused("review", objection);
  const agentAddress = await o.agent.getChangeAddress();
  const clause = precheckPayment(await readWallet(o.ctx), { to: offer.payTo, lovelace, agentAddress });
  if (clause) return refused(clause, "The wallet's rules refuse this payment.");

  let built;
  try {
    built = await buildPay(o.ctx, { agent: o.agent, agentKeyHash: o.agentKeyHash, to: offer.payTo, lovelace });
  } catch (err) {
    if (err instanceof UlyssesError) return refused(err.reason, err.message);
    throw err;
  }
  await built.sign();
  const payment: PaymentPayload = {
    x402Version: X402_VERSION,
    resource: required?.resource,
    accepted: offer,
    payload: { transaction: built.partialTx },
  };

  const paid = { lovelace, payTo: offer.payTo, txHash: built.txHash };
  o.onPaid?.(built.txHash);
  let second;
  try {
    second = await request({ [HEADER_PAYMENT]: toBase64Json(payment) });
  } catch {
    CachedFetcher.wrap(o.ctx.provider).clearVolatile();
    // Whether it went in is unknown: build nothing more on it (#40).
    o.ctx.chain?.drop();
    return { status: 0, contentType: "", body: "", truncated: false, outcome: "unsettled", ...paid };
  }
  // The server submits the transaction, not this process: forget what the
  // builders cached about the chain, or the next one reuses spent inputs.
  CachedFetcher.wrap(o.ctx.provider).clearVolatile();
  let settled = false;
  try {
    const receipt = second.res.headers.get(HEADER_RESPONSE);
    settled = receipt !== null && fromBase64Json<PaymentResponse>(receipt).success === true;
  } catch {
    // unreadable receipt: not settled
  }
  const outcome = settled && second.res.ok ? "paid" : "unsettled";
  // A payment the service settled can carry the next one before the chain
  // shows it (#40); one it did not may never land, so nothing is built on it.
  if (outcome === "paid") {
    try {
      o.ctx.chain?.record(built);
    } catch {
      // not on the chain's tip: record() dropped the chain, reads start fresh
    }
  } else o.ctx.chain?.drop();
  return { ...base(second), outcome, ...paid };
}
