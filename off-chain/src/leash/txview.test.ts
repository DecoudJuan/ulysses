import { describe, expect, it } from "vitest";

import { addressFromHex, addressToHex, decodeCbor, hexToBytes, paidTo, viewTx } from "./txview.js";

// A real transaction of a Yaci devnet faucet (a top-up of 100 ADA), signed.
const TOPUP =
  "84a400d9010281825820e4b3cbce348958c82eb23a755868087d82de2a52f6894c86848ddc3632ae4a2901018282583900814ccb9f2d13a574f1860ac67a88a8adbfb2150bc072576204090ed53cfaa1adc2eff97f509270a70a9a126ed1b0dd5e46085bc7ab9302be1a05f5e10082581d60a0f1aa7dca95017c11e7e373aebcf0c4568cf47ec12b94f8eb5bba8b1b000aa87b4b414fcc021a0002962107582024ff08a7f728937e5d01cc55619870ba457d17c94659637acabc5584f9dc440da100d90102818258209b0ee7e26318d3675742c8b841b981ae57c37bcbb2cc5625f80606b3256d08145840ff7b39c49fd36e91e584fdb3c2793d4f53fdcecd3334a9824f4fad17ef69f466a159f0f1271e05b4ede47bd21ccd872c64d168163809b5ed31dfbf0c14ece109f5a11902a2a1636d7367816a546f7075702046756e64";

describe("viewTx", () => {
  it("reads a signed transaction from its bytes", async () => {
    const view = await viewTx(TOPUP);
    expect(view.hash).toBe("98bfa0493c5d67401cadd3b100f7dbc09d101a9d7e413d496baac9a26ebae92d");
    expect(view.inputs).toEqual([
      { txHash: "e4b3cbce348958c82eb23a755868087d82de2a52f6894c86848ddc3632ae4a29", index: 1 },
    ]);
    expect(view.outputs).toHaveLength(2);
    expect(view.outputs[0]!.lovelace).toBe(100_000_000n);
    expect(view.outputs[0]!.address.startsWith("addr_test1")).toBe(true);
    expect(view.fee).toBe(0x29621n);
    expect(view.signedBy).toHaveLength(1);
    expect(paidTo(view, view.outputs[0]!.address)).toBe(100_000_000n);
  });

  it("does not count a signature over other bytes", async () => {
    // Same witness, one byte of the body changed (the amount).
    const tampered = TOPUP.replace("1a05f5e100", "1a05f5e101");
    const view = await viewTx(tampered);
    expect(view.hash).not.toBe("98bfa0493c5d67401cadd3b100f7dbc09d101a9d7e413d496baac9a26ebae92d");
    expect(view.signedBy).toEqual([]);
  });

  it("rejects what is not a transaction", async () => {
    await expect(viewTx("00")).rejects.toThrow();
    await expect(viewTx(TOPUP + "00")).rejects.toThrow();
    await expect(viewTx(TOPUP.slice(0, 80))).rejects.toThrow();
    await expect(viewTx("zz")).rejects.toThrow();
  });

  it("round-trips addresses", async () => {
    const { address } = (await viewTx(TOPUP)).outputs[0]!;
    expect(addressFromHex(addressToHex(address))).toBe(address);
  });
});

describe("decodeCbor", () => {
  it("refuses lengths beyond the data and deep nesting", () => {
    expect(() => decodeCbor(hexToBytes("9b00000000ffffffff"))).toThrow();
    expect(() => decodeCbor(hexToBytes("81".repeat(200) + "00"))).toThrow();
  });
  it("reads indefinite arrays and maps", () => {
    expect(decodeCbor(hexToBytes("9f0102ff")).value).toEqual([1n, 2n]);
    expect(decodeCbor(hexToBytes("bf0102ff")).value).toEqual({ entries: [[1n, 2n]] });
  });
});
