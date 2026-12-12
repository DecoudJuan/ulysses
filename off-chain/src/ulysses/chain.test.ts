import { describe, expect, it } from "vitest";

import { type ChainedTx, EXPIRY_GRACE_MS, linkOf, PaymentChain } from "./chain.js";

// Real bech32 addresses (the guard tests' fixtures): the wallet and the agent.
const WALLET =
  "addr_test1qp8lathmmah0zjjyyrtapqeqzlatml4p5ywxqxkz6kke4klcprsrl7ddj6sgx2mjue69v9hgkax3zurp5jrfwhd32sjqc8ak0q";
const AGENT =
  "addr_test1qzkssgdmmp9n63tp2f8mrs9kwzmw0q2fwg90xrhxacpurc3ghs4nt57y3r23kwx8hkkwlhumhucls5vw8hahxvmq0w5sgu2q9k";

const hash = (n: number) => n.toString(16).padStart(64, "0");
const utxo = (tx: number, index: number, address: string, lovelace: bigint) => ({
  txHash: hash(tx),
  outputIndex: index,
  address,
  value: { lovelace },
});

/** A payment: spends wallet output `from` (and an agent UTxO), remakes the wallet at index 1. */
function payment(tx: number, from: { tx: number; index: number }, until: number | null = null): ChainedTx {
  return {
    txHash: hash(tx),
    inputs: [utxo(from.tx, from.index, WALLET, 50_000_000n), utxo(900 + tx, 0, AGENT, 5_000_000n)],
    outputs: [
      { ...utxo(tx, 0, AGENT, 1_000_000n) },
      { ...utxo(tx, 1, WALLET, 49_000_000n), label: "wallet" },
      { ...utxo(tx, 2, AGENT, 3_800_000n), change: true },
    ],
    validity: until === null ? undefined : { until },
  } as unknown as ChainedTx;
}

const ref = (tx: number, index: number) => `${hash(tx)}#${index}`;

describe("linkOf", () => {
  it("takes the wallet input and the wallet output of a payment", () => {
    const link = linkOf(payment(1, { tx: 0, index: 0 }, 1_000));
    expect(link.walletIn).toBe(ref(0, 0));
    expect(link.walletOut.input).toEqual({ txHash: hash(1), outputIndex: 1 });
    expect(link.walletOut.output.address).toBe(WALLET);
    expect(link.walletOut.output.amount).toContainEqual({ unit: "lovelace", quantity: "49000000" });
    expect(link.until).toBe(1_000);
  });

  it("refuses a transaction without a wallet output", () => {
    const tx = payment(1, { tx: 0, index: 0 });
    const noWallet = { ...tx, outputs: tx.outputs.filter((o) => o.address !== WALLET) } as ChainedTx;
    expect(() => linkOf(noWallet)).toThrow();
  });
});

describe("PaymentChain", () => {
  it("builds the next payment on the last one's wallet output", () => {
    const chain = new PaymentChain();
    expect(chain.tip()).toBeNull();
    expect(chain.after()).toBeUndefined();

    const first = payment(1, { tx: 0, index: 0 });
    chain.record(first);
    expect(chain.tip()!.input).toEqual({ txHash: hash(1), outputIndex: 1 });

    const second = payment(2, { tx: 1, index: 1 });
    chain.record(second);
    expect(chain.size).toBe(2);
    expect(chain.tip()!.input.txHash).toBe(hash(2));
    expect(chain.after()).toEqual([first, second]);
    expect(chain.has(hash(1))).toBe(true);
  });

  it("drops the chain when a payment is not built on its tip", () => {
    const chain = new PaymentChain();
    chain.record(payment(1, { tx: 0, index: 0 }));
    // Built on the confirmed UTxO again, as if the chain were not there.
    expect(() => chain.record(payment(2, { tx: 0, index: 0 }))).toThrow(/tip/);
    expect(chain.size).toBe(0);
  });

  describe("reconcile", () => {
    const three = () => {
      const chain = new PaymentChain();
      chain.record(payment(1, { tx: 0, index: 0 }, 10_000));
      chain.record(payment(2, { tx: 1, index: 1 }, 20_000));
      chain.record(payment(3, { tx: 2, index: 1 }, 30_000));
      return chain;
    };

    it("is empty with nothing in flight", () => {
      expect(new PaymentChain().reconcile(ref(0, 0), 0)).toEqual({ status: "empty" });
    });

    it("keeps every link while the chain still shows the first one's input", () => {
      const chain = three();
      expect(chain.reconcile(ref(0, 0), 5_000)).toEqual({ status: "chained", inFlight: 3, confirmed: [] });
      expect(chain.size).toBe(3);
    });

    it("forgets the links the chain shows in a block, oldest first", () => {
      const chain = three();
      expect(chain.reconcile(ref(2, 1), 5_000)).toEqual({
        status: "chained",
        inFlight: 1,
        confirmed: [hash(1), hash(2)],
      });
      expect(chain.links.map((l) => l.txHash)).toEqual([hash(3)]);
      expect(chain.tip()!.input.txHash).toBe(hash(3));
    });

    it("empties once the last one is in a block: reads go back to the chain", () => {
      const chain = three();
      expect(chain.reconcile(ref(3, 1), 5_000)).toEqual({
        status: "chained",
        inFlight: 0,
        confirmed: [hash(1), hash(2), hash(3)],
      });
      expect(chain.tip()).toBeNull();
      expect(chain.after()).toBeUndefined();
    });

    it("drops the whole chain when another transaction spent the wallet first", () => {
      const chain = three();
      // An owner's rules change (tx 77) spent the confirmed wallet UTxO.
      expect(chain.reconcile(ref(77, 0), 5_000)).toEqual({
        status: "broken",
        reason: "overtaken",
        dropped: [hash(1), hash(2), hash(3)],
        confirmed: [],
      });
      expect(chain.tip()).toBeNull();
    });

    it("drops the chain when the wallet is gone", () => {
      const chain = three();
      expect(chain.reconcile(null, 5_000).status).toBe("broken");
    });

    it("drops the rest when a confirmed link was followed by something else", () => {
      const chain = three();
      // tx 1 is in a block, but a rival spent its output instead of tx 2.
      chain.reconcile(ref(1, 1), 5_000);
      expect(chain.reconcile(ref(88, 0), 6_000)).toMatchObject({
        status: "broken",
        dropped: [hash(2), hash(3)],
      });
    });

    it("drops the chain once the first link's validity is over and it is not in a block", () => {
      const chain = three();
      expect(chain.reconcile(ref(0, 0), 10_000 + EXPIRY_GRACE_MS).status).toBe("chained");
      expect(chain.reconcile(ref(0, 0), 10_001 + EXPIRY_GRACE_MS)).toMatchObject({
        status: "broken",
        reason: "expired",
      });
    });
  });
});
