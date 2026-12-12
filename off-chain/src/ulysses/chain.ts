/**
 * Ulysses: payments chained on payments that are not in a block yet (#40).
 *
 * The wallet is one UTxO, so every payment spends the output of the one before.
 * Waiting for each to confirm costs about 20 s a payment. Instead, the agent
 * keeps in memory the transactions it submitted that the chain does not show
 * yet, and builds the next one on their outputs:
 *
 *   - the wallet input is the last one's "wallet" output, which carries the
 *     updated rule state (what the period spent, payments made), so the chained
 *     payment is checked against the right numbers by the same validators;
 *   - they go to the builder as `after`: the agent's fee UTxOs they spent are
 *     not selected again, their change is, and the evaluator sees their outputs.
 *
 * Before each build the chain is reconciled with what the chain shows (one read
 * of the wallet UTxO): a link whose wallet output is on chain is confirmed and
 * forgotten; a chain whose first input is gone, and is not one of our outputs,
 * was overtaken (another party spent the wallet, or a link was dropped) and is
 * dropped whole; so is one whose first link's validity has ended. Every later
 * link spends an output of the one before, so none of them can land either.
 *
 * Nothing here is a secret: transactions are public once submitted. The chain
 * lives in memory, per process (MCP server) or per tab (web app), and every
 * send that touches it must be serialized by the caller.
 *
 * Browser-safe.
 */
import { type BuiltTxData, outputOf, toMeshUtxo, type UTxO } from "@meshsdk/core";

/** The members of a built transaction the chain reads. A `BuiltTx` is one. */
export type ChainedTx = Pick<BuiltTxData, "txHash" | "inputs" | "outputs" | "validity">;

export interface ChainLink {
  txHash: string;
  /** The wallet UTxO this transaction spends, as `txHash#index`. */
  walletIn: string;
  /** The wallet UTxO it makes: what the next one spends. */
  walletOut: UTxO;
  /** End of its validity (POSIX ms): after it, a link not on chain never will be. */
  until: number | null;
  built: ChainedTx;
}

/** What `reconcile` found. */
export type ChainSync =
  | { status: "empty" }
  /** Links still in flight; `confirmed` were seen in a block and forgotten. */
  | { status: "chained"; inFlight: number; confirmed: string[] }
  /** The chain was dropped: these transactions will not land. */
  | { status: "broken"; dropped: string[]; reason: "overtaken" | "expired"; confirmed: string[] };

/** How many unconfirmed payments may be stacked before the next waits for the first. */
export const MAX_CHAIN_DEPTH = 5;
/** Slack past a link's validity before it is called dead (indexers lag a block or two). */
export const EXPIRY_GRACE_MS = 60_000;

const refOf = (u: { input: { txHash: string; outputIndex: number } } | { txHash: string; outputIndex: number }) =>
  "input" in u ? `${u.input.txHash}#${u.input.outputIndex}` : `${u.txHash}#${u.outputIndex}`;

/** The link a transaction that spends and remakes the wallet ("wallet"-labelled output) would add. */
export function linkOf(built: ChainedTx): ChainLink {
  const out = outputOf(built as BuiltTxData, "wallet");
  const spent = built.inputs.find((i) => i.address === out.address);
  if (!spent) throw new Error(`Transaction ${built.txHash} does not spend the wallet it pays to.`);
  const mesh = toMeshUtxo(out);
  return {
    txHash: built.txHash,
    walletIn: refOf(spent),
    // An inline datum's hash is redundant; the indexers' copies drop it too (cleanUtxo).
    walletOut: mesh.output.plutusData ? { ...mesh, output: { ...mesh.output, dataHash: undefined } } : mesh,
    until: built.validity?.until ?? null,
    built,
  };
}

export class PaymentChain {
  #links: ChainLink[] = [];

  /** The links in flight, oldest first. */
  get links(): readonly ChainLink[] {
    return this.#links;
  }

  get size(): number {
    return this.#links.length;
  }

  has(txHash: string): boolean {
    return this.#links.some((l) => l.txHash === txHash);
  }

  /** The wallet UTxO to build on: the newest unconfirmed one, or null to read the chain. */
  tip(): UTxO | null {
    return this.#links.at(-1)?.walletOut ?? null;
  }

  /** What the builder gets as `after`, or undefined with nothing in flight. */
  after(): BuiltTxData[] | undefined {
    return this.#links.length ? this.#links.map((l) => l.built as BuiltTxData) : undefined;
  }

  /**
   * Add a transaction the network accepted. It must spend the current tip (or
   * the chain must be empty): a transaction built on anything else would make
   * the chain lie about which wallet UTxO is next.
   */
  record(built: ChainedTx): ChainLink {
    const link = linkOf(built);
    const tip = this.tip();
    if (tip && link.walletIn !== refOf(tip)) {
      this.#links = [];
      throw new Error(`Transaction ${built.txHash} does not spend the chain's tip; the chain was dropped.`);
    }
    this.#links.push(link);
    return link;
  }

  /** Forget every link (a rejection, or another party moved the wallet). Returns their hashes. */
  drop(): string[] {
    const dropped = this.#links.map((l) => l.txHash);
    this.#links = [];
    return dropped;
  }

  /**
   * Match the chain against the wallet UTxO the chain shows now (`onChain`, as
   * `txHash#index`, or null when there is none). Pure but for forgetting links.
   */
  reconcile(onChain: string | null, now: number): ChainSync {
    if (!this.#links.length) return { status: "empty" };
    const confirmed: string[] = [];
    const at = this.#links.findIndex((l) => refOf(l.walletOut) === onChain);
    if (at >= 0) {
      confirmed.push(...this.#links.slice(0, at + 1).map((l) => l.txHash));
      this.#links = this.#links.slice(at + 1);
      if (!this.#links.length) return { status: "chained", inFlight: 0, confirmed };
    }
    const first = this.#links[0]!;
    if (at < 0 && first.walletIn !== onChain) {
      return { status: "broken", dropped: this.drop(), reason: "overtaken", confirmed };
    }
    if (first.until !== null && now > first.until + EXPIRY_GRACE_MS) {
      return { status: "broken", dropped: this.drop(), reason: "expired", confirmed };
    }
    return { status: "chained", inFlight: this.#links.length, confirmed };
  }
}

/** The ref (`txHash#index`) of a UTxO, as the chain compares them. */
export function utxoRef(u: UTxO): string {
  return refOf(u);
}
