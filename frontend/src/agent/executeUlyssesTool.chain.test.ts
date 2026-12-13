// @vitest-environment node
// Node, not jsdom: Mesh's address codec checks `instanceof Uint8Array`, which
// fails across jsdom's realm (a browser has one realm). History only needs a
// localStorage, given below.
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  },
} as Storage;
import type { MeshWallet } from "@meshsdk/core";
import type { DeploymentRecord } from "../ulysses/deployment";
import type { ToolExecutionContext } from "./executeUlyssesTool";

// #40: the agent's payments chain on each other in the web app.
const MERCHANT =
  "addr_test1qp8lathmmah0zjjyyrtapqeqzlatml4p5ywxqxkz6kke4klcprsrl7ddj6sgx2mjue69v9hgkax3zurp5jrfwhd32sjqc8ak0q";
const WALLET =
  "addr_test1qzkssgdmmp9n63tp2f8mrs9kwzmw0q2fwg90xrhxacpurc3ghs4nt57y3r23kwx8hkkwlhumhucls5vw8hahxvmq0w5sgu2q9k";

const buildPay = vi.fn();
const readWallet = vi.fn();
const syncChain = vi.fn();

vi.mock("../ulysses/waitForTx", () => ({ waitForTxConfirmation: vi.fn().mockResolvedValue(false) }));

vi.mock("ulysses-off-chain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ulysses-off-chain")>();
  return { ...actual, buildPay, readWallet, syncChain };
});

const { executeUlyssesTool, _resetAgentChain } = await import("./executeUlyssesTool");
const { _resetPayGuard } = await import("./payGuard");

const hash = (n: number) => n.toString(16).padStart(64, "0");
const utxo = (tx: number, index: number, address: string, lovelace: bigint) => ({
  txHash: hash(tx),
  outputIndex: index,
  address,
  value: { lovelace },
});

/** What buildPay returns: a payment that spends `from` (the wallet UTxO it was built on). */
function built(tx: number, from: { txHash: string; outputIndex: number }, submit: () => Promise<unknown> = async () => undefined) {
  return {
    txHash: hash(tx),
    inputs: [{ ...utxo(0, 0, WALLET, 50_000_000n), txHash: from.txHash, outputIndex: from.outputIndex }],
    outputs: [utxo(tx, 0, MERCHANT, 1_000_000n), { ...utxo(tx, 1, WALLET, 49_000_000n), label: "wallet" }],
    validity: { until: Date.now() + 600_000 },
    sign: vi.fn().mockResolvedValue(undefined),
    submit,
  };
}

function makeWallet() {
  return {
    lovelace: 100_000_000n,
    cap: null,
    merchants: [MERCHANT],
    frozen: false,
    bigPaymentThreshold: null,
    paymentCap: null,
    merchantCaps: [],
    hours: [],
    payCount: null,
    expiresAt: null,
    rules: [],
  };
}

function makeCtx(): ToolExecutionContext {
  return {
    ulyssesCtx: { provider: {} } as unknown as ToolExecutionContext["ulyssesCtx"],
    record: {
      network: "preprod",
      deployment: { owners: ["ownerhash"], ownerThreshold: 1 },
      rules: [],
      merchants: { "clima-api": MERCHANT },
      roles: {},
      scripts: { walletAddress: WALLET },
    } as unknown as DeploymentRecord,
    wallet: makeWallet(),
    agentWallet: {} as MeshWallet,
    agentKeyHash: "agentkeyhash",
    agentAddress: "addr_test1_agent",
    onWalletChange: vi.fn(),
    onApprovalNeeded: vi.fn().mockReturnValue("req-1"),
    onHistoryChange: vi.fn(),
    onClauseTriggered: vi.fn(),
  };
}

const pay = (ctx: ToolExecutionContext, amountAda: number, id: string) =>
  executeUlyssesTool({ toolName: "pay", toolCallId: id, input: { merchant: "clima-api", amountAda } }, ctx);

/** The wallet UTxO each buildPay call was given to build on (null: read from the chain). */
let builtOn: (string | null)[] = [];

beforeEach(() => {
  localStorage.clear();
  _resetPayGuard();
  _resetAgentChain();
  buildPay.mockReset();
  readWallet.mockReset().mockResolvedValue(makeWallet());
  syncChain.mockReset().mockResolvedValue({ status: "chained", inFlight: 1, confirmed: [] });
  builtOn = [];
});

/** buildPay builds on the chain's tip, as the library does, or on the confirmed UTxO (tx 0). */
function chainingBuilds(submits: (() => Promise<unknown>)[] = []) {
  let n = 0;
  buildPay.mockImplementation(async (ctx: { chain?: { tip(): { input: { txHash: string; outputIndex: number } } | null } }) => {
    const tip = ctx.chain?.tip() ?? null;
    builtOn.push(tip ? tip.input.txHash : null);
    n += 1;
    return built(n, tip ? tip.input : { txHash: hash(0), outputIndex: 0 }, submits[n - 1]);
  });
}

describe("chained agent payments in the web app (#40)", () => {
  it("sends three payments back to back, each built on the one before", async () => {
    chainingBuilds();
    const ctx = makeCtx();
    // Asked at once, as parallel tool calls: queued, not refused as "in flight".
    const results = await Promise.all([pay(ctx, 1, "a"), pay(ctx, 2, "b"), pay(ctx, 3, "c")]);

    expect(results.map((r) => (r.output as { status?: string })?.status)).toEqual(["sent", "sent", "sent"]);
    expect(builtOn).toEqual([null, hash(1), hash(2)]);
    // The precheck of a chained payment reads the newest payment's state.
    expect(readWallet).toHaveBeenCalledWith(expect.objectContaining({ chain: expect.anything() }));
  });

  it("refuses clearly when the network rejects a chained payment, and the next one starts fresh", async () => {
    chainingBuilds([vi.fn().mockResolvedValue(undefined), vi.fn().mockRejectedValue(new Error("BadInputsUTxO"))]);
    const ctx = makeCtx();

    expect((await pay(ctx, 1, "a")).output).toMatchObject({ status: "sent" });
    const refused = await pay(ctx, 2, "b");
    expect(refused.errorText).toMatch(/La red rechazó este pago/);

    // The parent never confirms (waitForTxConfirmation resolves false): the
    // chain is dropped and the next payment is built on what the chain shows.
    const third = await pay(ctx, 3, "c");
    expect(third.output).toMatchObject({ status: "sent" });
    expect(builtOn).toEqual([null, hash(1), null]);
  });

  it("tells the agent when payments in flight were dropped", async () => {
    chainingBuilds();
    const ctx = makeCtx();
    await pay(ctx, 1, "a");
    syncChain.mockImplementationOnce(async (c: { chain: { drop(): string[] } }) => ({
      status: "broken",
      reason: "overtaken",
      dropped: c.chain.drop(),
      confirmed: [],
    }));

    const next = await pay(ctx, 2, "b");
    expect(next.output).toMatchObject({ status: "sent", notice: expect.stringContaining(hash(1)) });
    expect(builtOn).toEqual([null, null]);
  });
});

describe("a big payment that cannot be prepared (review 3)", () => {
  it("is taken out of the approval queue and reported, not left pending for ever", async () => {
    buildPay.mockRejectedValue(new Error("fetch failed"));
    const ctx = makeCtx();
    ctx.wallet = { ...makeWallet(), bigPaymentThreshold: 5_000_000n };
    const dropApproval = vi.fn();
    const result = await executeUlyssesTool(
      { toolName: "pay", toolCallId: "big", input: { merchant: "clima-api", amountAda: 10 } },
      { ...ctx, dropApproval },
    );
    expect(ctx.onApprovalNeeded).toHaveBeenCalled();
    expect(dropApproval).toHaveBeenCalledWith("req-1");
    expect(result.output).toBeUndefined();
    expect(result.errorText).toMatch(/No se pudo preparar el pago para la firma del dueño/);
  });
});
