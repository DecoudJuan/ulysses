/**
 * The wallet registry: where `ulysses-wallet create` leaves the deployment
 * record of a new wallet, so the web app finds it when the owner's Lace
 * connects.
 *
 *   POST /registry                 a deployment record (public data only)
 *   GET  /registry/<ownerKeyHash>  the records that name that key as an owner
 *
 * Nothing here is a secret and nothing here is trusted: the app recomputes the
 * wallet's address from the record's parameters and reads the chain before it
 * opens anything. The checks below only keep junk and spam out:
 *
 * - the record has the shape of a deployment record, within a size limit;
 * - its wallet address is the script address of its wallet policy;
 * - the wallet's NFT is on chain at that address;
 * - one record per owner and wallet, first come first kept, at most
 *   MAX_PER_OWNER wallets per owner, and a few POSTs per IP per hour.
 *
 * Stored in the queue's KV namespace under `reg:<ownerKeyHash>:<walletAddress>`,
 * with no expiry.
 */
import { z } from "zod";

import { addressToHex } from "../../off-chain/src/ulysses/txview";

import type { Store } from "./app";

export const MAX_RECORD_BYTES = 32_000;
export const MAX_PER_OWNER = 50;
export const POSTS_PER_IP_PER_HOUR = 10;
/** hex("ulysses-wallet"): the wallet NFT's asset name. */
export const WALLET_TOKEN_NAME = "756c79737365732d77616c6c6574";

const hex = (bytes: number) => z.string().regex(new RegExp(`^[0-9a-f]{${bytes * 2}}$`));
const keyHash = hex(28);
const address = z.string().max(200).regex(/^addr_test1[02-9ac-hj-np-z]{20,}$/);
const url = z.string().max(200).regex(/^https?:\/\/[^\s"'<>]+$/);
const name = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/i);
const ref = z.object({ txHash: hex(32), outputIndex: z.number().int().min(0).max(65_535) });
const ada = z.number().positive().max(1_000_000);
const menu = (item: z.ZodType) => z.array(item).max(20);

const deploymentSchema = z.object({
  owners: z.array(keyHash).min(1).max(10),
  ownerThreshold: z.number().int().min(1).max(10),
  agentKeyHash: keyHash,
  recoveryAddress: address,
  capMenuAda: menu(ada).min(1),
  bigPaymentMenuAda: menu(ada).optional(),
  paymentCapMenuAda: menu(ada).optional(),
  hoursMenu: menu(z.object({ fromHour: z.number().int().min(0).max(23), toHour: z.number().int().min(0).max(23) })).optional(),
  paymentCountMenu: menu(z.number().int().positive().max(10_000)).optional(),
  intervalMs: z.number().int().positive(),
  applyDelayMs: z.number().int().min(0),
  protocol: z
    .object({
      seed: ref,
      authKeyHash: keyHash,
      applyDelayMs: z.number().int().min(0),
      fee: z.object({ bps: z.number().int().min(0).max(10_000), minLovelace: z.number().int().min(0), address }),
    })
    .optional(),
  networkId: z.literal(0),
  settingsSeed: ref,
  limitsSeed: ref,
  walletSeed: ref,
});

/** What is stored: unknown keys are dropped, so only these fields ever reach the KV. */
export const registryRecordSchema = z.object({
  network: z.literal("preprod"),
  deployedAt: z.string().max(40).optional(),
  deployment: deploymentSchema,
  rules: z.array(z.object({ kind: z.string().max(20) }).catchall(z.unknown())).max(20),
  merchants: z.record(name, address).refine((m) => Object.keys(m).length <= 20, "At most 20 merchants."),
  app: url.optional(),
  services: z.object({ url, x402: z.record(name, url) }).optional(),
  roles: z.record(z.string().max(40), address.nullable()),
  scripts: z.object({ walletAddress: address, walletPolicy: keyHash }).catchall(z.unknown()),
});
export type RegistryRecord = z.infer<typeof registryRecordSchema>;

export interface RegistryWorld {
  /** Whether `address` holds at least one of `unit` (policy id + asset name, hex). */
  holds(address: string, unit: string): Promise<boolean>;
  now(): number;
}

type Reply = (body: unknown, status?: number) => Response;

/** The script address of `policy` on preprod, as its wallet would sit at. */
export function isScriptAddressOf(walletAddress: string, policy: string): boolean {
  try {
    const bytes = addressToHex(walletAddress);
    const header = parseInt(bytes.slice(0, 2), 16);
    // Odd header types have a script as the payment credential; network 0 is testnet.
    return (header >> 4) % 2 === 1 && (header & 0x0f) === 0 && bytes.slice(2, 58) === policy;
  } catch {
    return false;
  }
}

async function rateLimited(store: Store, ip: string, now: number): Promise<boolean> {
  const key = `rl:reg:${ip.slice(0, 64)}:${Math.floor(now / 3_600_000)}`;
  const count = Number((await store.get(key)) ?? "0");
  if (count >= POSTS_PER_IP_PER_HOUR) return true;
  await store.put(key, String(count + 1), { expirationTtl: 3_700 });
  return false;
}

export async function registry(request: Request, url: URL, store: Store, world: RegistryWorld, reply: Reply): Promise<Response> {
  const fail = (status: number, error: string) => reply({ error }, status);
  const [, , owner] = url.pathname.split("/");

  if (request.method === "GET" && owner) {
    const kh = owner.toLowerCase();
    if (!keyHash.safeParse(kh).success) return fail(400, "Pass the owner's payment key hash (56 hex characters).");
    const { keys } = await store.list({ prefix: `reg:${kh}:`, limit: MAX_PER_OWNER });
    const items = await Promise.all(keys.map((k) => store.get(k.name)));
    return reply(items.flatMap((i) => (i ? [JSON.parse(i) as unknown] : [])));
  }

  if (request.method === "POST" && !owner) {
    const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
    if (await rateLimited(store, ip, world.now())) return fail(429, "Too many registrations from this address. Try again in an hour.");

    const text = await request.text();
    if (text.length > MAX_RECORD_BYTES) return fail(413, `The record is larger than ${MAX_RECORD_BYTES} bytes.`);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return fail(400, "Send a deployment record as JSON.");
    }
    const parsed = registryRecordSchema.safeParse(body);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return fail(400, `Not a deployment record: ${first ? `${first.path.join(".")}: ${first.message}` : "invalid"}.`);
    }
    const record = parsed.data;
    const { walletAddress, walletPolicy } = record.scripts;
    if (!isScriptAddressOf(walletAddress, walletPolicy)) {
      return fail(400, "scripts.walletAddress is not the address of scripts.walletPolicy.");
    }
    let onChain: boolean;
    try {
      onChain = await world.holds(walletAddress, walletPolicy + WALLET_TOKEN_NAME);
    } catch {
      return fail(503, "Could not read the chain. Try again in a minute.");
    }
    if (!onChain) return fail(400, "That wallet is not on chain (its NFT is not at its address).");

    const stored = JSON.stringify(record);
    const owners = [...new Set(record.deployment.owners)];
    // Every check before any write, so a refusal leaves nothing half stored.
    const toWrite: string[] = [];
    for (const kh of owners) {
      const key = `reg:${kh}:${walletAddress}`;
      const existing = await store.get(key);
      if (existing !== null) {
        if (existing !== stored) return fail(409, "That wallet is registered already with another record.");
        continue;
      }
      const { keys } = await store.list({ prefix: `reg:${kh}:`, limit: MAX_PER_OWNER });
      if (keys.length >= MAX_PER_OWNER) return fail(429, "Too many wallets registered for one of its owners.");
      toWrite.push(key);
    }
    for (const key of toWrite) await store.put(key, stored);
    return reply({ wallet: walletAddress, owners }, toWrite.length > 0 ? 201 : 200);
  }
  return fail(404, "Not found.");
}
