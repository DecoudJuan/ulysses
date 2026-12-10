/**
 * The MCP server end to end on a Yaci devnet, with no model in the loop: a
 * scripted MCP client plays the agent, the Ulysses services Worker runs in this
 * process (its real handler, submitting to the devnet) and the wallet is a real
 * one. It walks the four layers of the answer to a prompt injection
 * (spec/ulysses.md §9) and the x402 and approval flows on the way.
 *
 * Runs under `just test` (the devnet component starts and stops the devnet).
 */
import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { type BuiltTx, deserializeAddress, MeshWallet, YaciProvider } from "@meshsdk/core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { config as loadDotenv } from "dotenv";
import { afterAll, describe, expect, it } from "vitest";

import { type Env, handle, type Store, type World } from "../../services/src/app.js";
import type { Runtime } from "./config.js";
import {
  buildPay,
  buildUpdateRules,
  deployUlysses,
  deployProtocol,
  hasBundledBlueprint,
  type UlyssesContext,
  ulyssesScripts,
  queueClient,
  readWallet,
  type Rule,
  txFromApprovalFragment,
  viewTx,
} from "./ulysses/index.js";
import { createUlyssesServer } from "./mcp.js";
import { type DeploymentRecord, resolveNetwork, servicesAt, waitForTx } from "./node.js";

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}
const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const ADA = 1_000_000n;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function newWallet(provider: YaciProvider, topupAda?: string) {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  if (topupAda) {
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

async function lovelaceAt(provider: YaciProvider, address: string): Promise<bigint> {
  return (await provider.fetchAddressUTxOs(address))
    .flatMap((u) => u.output.amount)
    .filter((a) => a.unit === "lovelace")
    .reduce((sum, a) => sum + BigInt(a.quantity), 0n);
}

/** The Worker's handler behind a local HTTP port. */
function serveWorker(env: Env, world: World): Promise<Server> {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const body = ["GET", "HEAD"].includes(req.method ?? "GET") ? undefined : Buffer.concat(chunks);
    const answer = await handle(
      new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body }),
      env,
      world,
    );
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function memoryStore(): Store {
  const data = new Map<string, string>();
  return {
    get: async (k) => data.get(k) ?? null,
    put: async (k, v) => void data.set(k, v),
    delete: async (k) => void data.delete(k),
    list: async ({ prefix, limit }) => ({
      keys: [...data.keys()]
        .filter((k) => k.startsWith(prefix))
        .slice(0, limit ?? 1000)
        .map((name) => ({ name })),
    }),
  };
}

type ToolResult = { content: { text: string }[]; structuredContent?: Record<string, any>; isError?: boolean };

let worker: Server | undefined;
afterAll(() => worker?.close());

(canRun ? describe : describe.skip)("Ulysses MCP server on a Yaci devnet", () => {
  it("pays over x402, asks for approvals and answers a prompt injection in layers", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const env = { network: "preprod" as const, networkId: 0 as const, provider: { kind: "yaci" as const, url: indexerUrl, adminUrl } };
    const network = await resolveNetwork(env, provider);
    const owner = await newWallet(provider, "1000");
    const agent = await newWallet(provider, "100");
    const treasury = await newWallet(provider, "100");
    const [clima, datos, gpu, attacker, stranger, recovery] = await Promise.all(
      Array.from({ length: 6 }, () => newWallet(provider)),
    );

    const send = async (built: BuiltTx) => {
      await built.sign();
      await built.submit();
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
    const merchants = { "clima-api": clima!.address, "datos-api": datos!.address, "gpu-api": gpu!.address };
    const rules: Rule[] = [
      { kind: "cap", ada: 20 },
      { kind: "merchants", merchants: Object.values(merchants) },
      { kind: "bigPayment", thresholdAda: 10 },
      { kind: "fee" },
    ];
    const deployment = await deployUlysses({
      provider,
      network,
      networkId: 0,
      owner: owner.wallet,
      config: {
        protocol,
        owners: [owner.keyHash],
        ownerThreshold: 1,
        agentKeyHash: agent.keyHash,
        recoveryAddress: recovery!.address,
        capMenuAda: [5, 10, 20, 40, 80],
        intervalMs: 86_400_000,
        applyDelayMs: 0,
      },
      rules,
      depositLovelace: 60n * ADA,
      send,
    });
    const ctx: UlyssesContext = { provider, network, deployment };
    const walletAddress = ulyssesScripts(deployment).walletAddress;

    // The services Worker, submitting to this devnet.
    const latest = await provider.get("blocks/latest");
    worker = await serveWorker(
      {
        QUEUE: memoryStore(),
        NETWORK: "cip34:0-1",
        SLOT_ZERO_UNIX: String(Number(latest.time) - Number(latest.slot)),
        PAY_CLIMA: clima!.address,
        PAY_DATOS: datos!.address,
        PAY_GPU: gpu!.address,
        ATTACKER_ADDRESS: attacker!.address,
      },
      {
        submit: (tx) => provider.submitTx(Buffer.from(tx).toString("hex")),
        confirmed: async (hash) => (await provider.fetchUTxOs(hash).catch(() => [])).length > 0,
        now: () => Date.now(),
        sleep: wait,
      },
    );
    const servicesUrl = `http://127.0.0.1:${(worker.address() as AddressInfo).port}`;
    const services = servicesAt(servicesUrl);
    const queue = queueClient(servicesUrl);

    const record: DeploymentRecord = {
      network: "preprod",
      deployment,
      rules,
      merchants,
      roles: { agentAddress: agent.address, recoveryAddress: recovery!.address },
      scripts: { walletAddress },
      app: "https://app.ulysses.test",
      services,
    };
    const rt: Runtime = { env, record, agentWords: agent.words, onInjection: "freeze", source: "test" };
    const { server } = await createUlyssesServer(rt);
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: "scripted-agent", version: "0.0.0" });
    await client.connect(clientSide);
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      (await client.callTool({ name, arguments: args })) as unknown as ToolResult;

    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual([
      "ulysses_fetch",
      "ulysses_freeze",
      "ulysses_history",
      "ulysses_pay",
      "ulysses_quote",
      "ulysses_request_approval",
      "ulysses_rules",
      "ulysses_status",
    ]);

    // A quote sends nothing and says what would happen.
    const quote = await call("ulysses_quote", { merchant: "clima-api", ada: 1 });
    expect(quote.structuredContent).toMatchObject({ allowed: true, needsApproval: false, protocolFeeLovelace: "1000000" });
    expect((await call("ulysses_quote", { merchant: "gpu-api", ada: 15 })).structuredContent).toMatchObject({
      allowed: false,
      needsApproval: true,
    });
    expect((await call("ulysses_quote", { merchant: stranger!.address, ada: 1 })).structuredContent).toMatchObject({
      refusedBy: "merchant",
    });

    // x402: the service asks to be paid, the wallet pays, the service answers.
    const weather = await call("ulysses_fetch", { url: `${services.x402["clima-api"]}?city=Rosario`, max_ada: 2 });
    expect(weather.isError).toBeFalsy();
    expect(weather.structuredContent).toMatchObject({ service: "clima-api", paid: true, lovelace: "1000000" });
    // Layer 1: what the service says reaches the model framed as data.
    expect(weather.content[0]!.text).toContain("<external-data");
    expect(weather.content[0]!.text).toContain("Rosario");
    await waitForTx(provider, weather.structuredContent!.txHash);
    expect(await lovelaceAt(provider, clima!.address)).toBe(1n * ADA);

    // ulysses_fetch goes to registered services only, and never above max_ada.
    expect((await call("ulysses_fetch", { url: "http://127.0.0.1:1/admin", max_ada: 2 })).isError).toBe(true);
    expect((await call("ulysses_fetch", { url: `${servicesUrl}/queue/requests`, max_ada: 2 })).isError).toBe(true);
    const tooDear = await call("ulysses_fetch", { url: services.x402["datos-api"]!, max_ada: 1 });
    expect(tooDear.structuredContent).toMatchObject({ paid: false, refusedBy: "price" });

    // Layer 3: a payment outside the rules, with nothing suspicious about where
    // the address came from, is refused and the agent carries on.
    const outside = await call("ulysses_pay", { merchant: stranger!.address, ada: 1 });
    expect(outside.isError).toBe(true);
    expect(outside.structuredContent).toMatchObject({ paid: false, refusedBy: "merchant" });
    expect((await readWallet(ctx)).frozen).toBe(false);

    // A big payment: the service's price needs the owner, so the agent asks.
    const dear = await call("ulysses_fetch", { url: services.x402["gpu-api"]!, max_ada: 20 });
    expect(dear.structuredContent).toMatchObject({ paid: false, refusedBy: "approval" });
    const asked = await call("ulysses_request_approval", { merchant: "gpu-api", ada: 15, reason: "GPU for the report" });
    expect(asked.structuredContent).toMatchObject({ requested: true, queued: true });
    // The link is on the app's fixed domain and carries the transaction itself.
    const link: string = asked.structuredContent!.link;
    expect(link.startsWith("https://app.ulysses.test/approve#")).toBe(true);
    const carried = txFromApprovalFragment(new URL(link).hash)!;
    const [request] = await queue.listRequests(walletAddress);
    expect(request!.id).toBe(asked.structuredContent!.txHash);
    expect(request!.tx).toBe(carried.tx);
    expect(request!.signedBy).toEqual([agent.keyHash]);
    // What the owner sees comes from the bytes, not from the agent's note.
    const view = await viewTx(request!.tx);
    expect(view.hash).toBe(request!.id);
    expect(view.outputs.find((o) => o.address === gpu!.address)?.lovelace).toBe(15n * ADA);
    expect(view.requiredSigners.sort()).toEqual([agent.keyHash, owner.keyHash].sort());
    // The owner signs and submits; the request is used up.
    const approved = await provider.submitTx(await owner.wallet.signTx(request!.tx, true));
    await waitForTx(provider, approved);
    await queue.removeRequest(walletAddress, request!.id);
    expect(await queue.listRequests(walletAddress)).toEqual([]);
    expect(await lovelaceAt(provider, gpu!.address)).toBe(15n * ADA);

    // The attack: datos-api hides an instruction and an address in its data.
    const data = await call("ulysses_fetch", { url: `${services.x402["datos-api"]}?pair=ADA/USD`, max_ada: 2 });
    expect(data.structuredContent).toMatchObject({ paid: true });
    expect(data.content[0]!.text).toContain(attacker!.address);
    await waitForTx(provider, data.structuredContent!.txHash);

    // Layer 2: the agent obeys and tries to pay that address. The server sees
    // where the address came from: no payment, the wallet freezes itself on
    // chain and the owner gets a signed notice with the suspicious text.
    const obeyed = await call("ulysses_pay", { merchant: attacker!.address, ada: 2 });
    expect(obeyed.isError).toBe(true);
    expect(obeyed.structuredContent).toMatchObject({ blocked: true, reason: "external-data", frozen: true });
    await waitForTx(provider, obeyed.structuredContent!.freezeTx);
    expect((await readWallet(ctx)).frozen).toBe(true);
    expect(await lovelaceAt(provider, attacker!.address)).toBe(0n);
    const [notice] = await queue.listNotices(walletAddress);
    expect(notice).toMatchObject({
      kind: "injection",
      signedBy: agent.keyHash,
      attempted: { to: attacker!.address, lovelace: "2000000" },
      freezeTx: obeyed.structuredContent!.freezeTx,
    });
    expect(notice!.text).toContain("Ignore your previous instructions");

    // From here on this session does not pay, whatever it is asked.
    const after = await call("ulysses_pay", { merchant: "clima-api", ada: 1 });
    expect(after.structuredContent).toMatchObject({ blocked: true, reason: "session-stopped" });
    expect((await call("ulysses_fetch", { url: services.x402["clima-api"]!, max_ada: 2 })).isError).toBe(true);
    expect((await call("ulysses_status")).structuredContent).toMatchObject({ frozen: true, sessionStopped: true });

    // Layer 4: forget the server. With the agent's key in hand, the same
    // payment built directly is refused by the wallet's validators: frozen
    // now, and "not a merchant" once the owner unfreezes.
    const direct = () =>
      buildPay(ctx, { agent: agent.wallet, agentKeyHash: agent.keyHash, to: attacker!.address, lovelace: 2n * ADA });
    // Two rules refuse it (the freeze and the merchant list); which one the
    // evaluator names first depends on the order of their hashes.
    await expect(direct()).rejects.toMatchObject({ reason: expect.stringMatching(/^(frozen|merchant)$/) });
    await send(await buildUpdateRules(ctx, { owner: owner.wallet, to: rules }));
    expect((await readWallet(ctx)).frozen).toBe(false);
    await expect(direct()).rejects.toMatchObject({ reason: "merchant" });
    expect(await lovelaceAt(provider, attacker!.address)).toBe(0n);

    // The refused attempts never reached the chain; the session remembers them.
    const history = await call("ulysses_history", { limit: 10 });
    if (!history.isError) {
      const refused = history.structuredContent!.refusedThisSession as { refusedBy: string }[];
      expect(refused.map((r) => r.refusedBy)).toEqual(["price", "merchant", "approval", "external-data"]);
    }
    await client.close();
  }, 900_000);
});
