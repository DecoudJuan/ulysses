/**
 * Node-only helpers: read the environment, connect to the chain, load keys and
 * deployments. Frontends import the package root instead, which has no Node
 * dependencies.
 *
 * Where the chain is read from, in order:
 *   1. INDEXER_URL set (a local devnet from `just -f devnet/Justfile dev`): Yaci.
 *   2. BLOCKFROST_PROJECT_ID set: Blockfrost.
 *   3. DEMETER_API_KEY set: Demeter's Blockfrost-compatible API.
 *   4. Otherwise Koios, with KOIOS_API_KEY if set (higher limits) or without a key.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  BlockfrostProvider,
  customNetwork,
  deserializeAddress,
  KoiosProvider,
  MeshWallet,
  type NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

import { assignSlots, type UlyssesDeployment, type Rule, ulyssesScripts } from "./ulysses/scripts.js";

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

const demeterUrl = (network: Network, apiKey: string) =>
  `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`;

export type ChainProvider = BlockfrostProvider | YaciProvider | KoiosProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; url: string }
  | { kind: "blockfrost-project"; projectId: string }
  | { kind: "koios"; network: Network; token?: string };

export interface UlyssesEnv {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
}

/** Read `../.env` (network and devnet seam) and `.env.local` (secrets). */
export function loadEnv(envFiles = ["../.env", ".env.local", ".env"]): UlyssesEnv {
  for (const path of envFiles) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }
  const network = (process.env.CARDANO_NETWORK ?? "preprod") as Network;
  if (!(network in NETWORK_IDS)) throw new Error("CARDANO_NETWORK must be preview, preprod or mainnet");
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
  const demeterKey = (process.env.DEMETER_API_KEY ?? "").trim();
  const blockfrostId = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();
  const koiosToken = (process.env.KOIOS_API_KEY ?? "").trim();
  const provider: ProviderConfig = indexerUrl
    ? { kind: "yaci", url: indexerUrl, adminUrl: (process.env.YACI_ADMIN_URL ?? "").trim() || undefined }
    : blockfrostId
      ? { kind: "blockfrost-project", projectId: blockfrostId }
      : demeterKey
        ? { kind: "blockfrost", url: demeterUrl(network, demeterKey) }
        : { kind: "koios", network, token: koiosToken || undefined };
  return { network, networkId: NETWORK_IDS[network], provider };
}

export function createProvider(config: ProviderConfig): ChainProvider {
  switch (config.kind) {
    case "yaci":
      return config.adminUrl ? new YaciProvider(config.url, config.adminUrl) : new YaciProvider(config.url);
    case "blockfrost":
      return new BlockfrostProvider(config.url);
    case "blockfrost-project":
      return new BlockfrostProvider(config.projectId);
    case "koios": {
      const net = config.network === "mainnet" ? "api" : config.network;
      return config.token ? new KoiosProvider(net, config.token) : new KoiosProvider(net);
    }
  }
}

/**
 * The network to build for. A public network is known by name; a local devnet
 * is described as a `customNetwork` with its own slot clock.
 */
export async function resolveNetwork(env: UlyssesEnv, provider: ChainProvider): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;
  const yaci = provider as YaciProvider;
  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await yaci.get("genesis");
    if (Number(genesis?.slot_length) > 0) slotLengthMs = Number(genesis.slot_length) * 1000;
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic)) magic = genesis.network_magic;
  } catch {
    // Yaci Store has no genesis endpoint: keep 1 s slots.
  }
  const block = await yaci.get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error("The devnet returned no latest block to derive its slot timing");
  }
  return customNetwork({
    name: "devnet",
    magic,
    systemStart: time * 1000 - slot * slotLengthMs,
    slotLengthMs,
    epochLength,
  });
}

/** A signing wallet from a mnemonic, sharing the provider (so its UTxO cache is cleared on submit). */
export async function walletFromMnemonic(words: string[], provider: ChainProvider, networkId: 0 | 1) {
  const wallet = new MeshWallet({ networkId, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  return { wallet, address, keyHash: deserializeAddress(address).pubKeyHash };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until the provider indexes `txHash`. */
export async function waitForTx(provider: ChainProvider, txHash: string, timeoutMs = 360_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not indexed yet
    }
    await wait(3000);
  }
  throw new Error(`tx ${txHash} was not confirmed in time`);
}

/** What `scripts/deploy-preprod.ts` writes to `deployments/<network>.json`. */
export interface DeploymentRecord {
  network: Network;
  deployment: UlyssesDeployment;
  /** The rules currently in the wallet, as the app describes them. */
  rules: Rule[];
  merchants: Record<string, string>;
  roles: { agentAddress: string; recoveryAddress: string; [role: string]: string | null };
  scripts: Record<string, unknown>;
  /**
   * The Ulysses app the owner uses (approvals, unfreezing). Links handed to an
   * agent are built from this, never from anything the agent says.
   */
  app?: string;
  /** The Ulysses services Worker: the request queue and the paid (x402) services. */
  services?: {
    url: string;
    /** Paid service URL of each merchant name; `ulysses_fetch` goes nowhere else. */
    x402: Record<string, string>;
  };
}

/** The `scripts` block of a deployment record: every hash and address the app shows. */
export function recordScripts(deployment: UlyssesDeployment, rules: Rule[]): Record<string, unknown> {
  const s = ulyssesScripts(deployment);
  return {
    walletAddress: s.walletAddress,
    walletPolicy: s.walletHash,
    settingsPolicy: s.settingsPolicy,
    settingsAddress: s.settingsAddress,
    limitsPolicy: s.limitsPolicy,
    limitsAddress: s.limitsAddress,
    ulyssesAdmin: s.adminHash,
    capMenu: s.capMenu,
    rules: assignSlots([], rules).map((r) => ({ rule: r, hash: s.ruleHash(r) })),
    ownerDeposit: s.depositHash,
    ruleMenu: [...s.merchantSlots, ...s.bigPaymentMenu, ...s.paymentCapMenu, ...s.merchantCapSlots],
    // The payment windows (UTC hours), payment counts per period and agent key expiry slots.
    hoursMenu: s.hoursMenu,
    paymentCountMenu: s.paymentCountMenu,
    expirySlots: s.expirySlots,
    // What the agent may add on its own: an empty merchant slot (a freeze).
    freezeRules: s.merchantSlots,
  };
}

/** The services block of a record for a Ulysses services Worker at `url`. */
export function servicesAt(url: string): NonNullable<DeploymentRecord["services"]> {
  const base = url.replace(/\/+$/, "");
  return {
    url: base,
    x402: {
      "clima-api": `${base}/x402/clima`,
      "datos-api": `${base}/x402/datos`,
      "gpu-api": `${base}/x402/gpu`,
    },
  };
}

/**
 * Point a record at another app or services Worker (a local `wrangler dev`, a
 * staging deploy) with ULYSSES_APP_URL and ULYSSES_SERVICES_URL. These come from
 * the environment of whoever runs the process, never from a tool argument.
 */
export function withEndpointOverrides(record: DeploymentRecord): DeploymentRecord {
  const app = (process.env.ULYSSES_APP_URL ?? "").trim();
  const services = (process.env.ULYSSES_SERVICES_URL ?? "").trim();
  return {
    ...record,
    ...(app ? { app: app.replace(/\/+$/, "") } : {}),
    ...(services ? { services: servicesAt(services) } : {}),
  };
}

export function deploymentPath(network: Network): string {
  return `../deployments/${network}.json`;
}

export function loadDeploymentRecord(network: Network): DeploymentRecord {
  const path = deploymentPath(network);
  if (!existsSync(path)) throw new Error(`No deployment at ${path}. Run \`just -f off-chain/Justfile deploy-preprod\`.`);
  return JSON.parse(readFileSync(path, "utf8")) as DeploymentRecord;
}

export function saveDeploymentRecord(record: DeploymentRecord): void {
  writeFileSync(deploymentPath(record.network), JSON.stringify(record, null, 2) + "\n");
}
