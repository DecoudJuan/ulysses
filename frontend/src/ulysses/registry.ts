import { deserializeDatum } from "@meshsdk/core";
import { ulyssesScripts, type UlyssesProvider } from "ulysses-off-chain";
import { servicesBaseUrl } from "../agent/executeUlyssesTool";
import { parseDeploymentRecord, type DeploymentRecord } from "./deployment";

/**
 * The wallets `ulysses-wallet create` registered for an owner (services
 * Worker, GET /registry/<keyHash>). Nothing from there is trusted as is: each
 * record goes through `verifyOwnRecord` before the app opens it.
 */
export async function fetchRegisteredRecords(ownerKeyHash: string, base = servicesBaseUrl()): Promise<DeploymentRecord[]> {
  const res = await fetch(`${base}/registry/${encodeURIComponent(ownerKeyHash)}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`registry ${res.status}`);
  const body: unknown = await res.json();
  if (!Array.isArray(body)) return [];
  return body.slice(0, 50).flatMap((item) => {
    const record = parseDeploymentRecord(item);
    return record ? [record] : [];
  });
}

type PlutusJson = { fields?: { list?: { bytes?: string }[]; int?: number | bigint; bytes?: string }[] };

/**
 * Whether `record` describes a live wallet that `ownerKeyHash` owns, read from
 * the chain and not from the record:
 * - the wallet address is the one its parameters produce;
 * - its NFT sits there (the wallet exists and is open);
 * - the factory limits (`ulysses_limits`, minted once, at an address nothing
 *   can spend) list exactly the record's owners and threshold, and that key
 *   is among them. Those limits are what the contract checks signatures against.
 */
export async function verifyOwnRecord(
  record: DeploymentRecord,
  ownerKeyHash: string,
  provider: UlyssesProvider,
): Promise<boolean> {
  try {
    const d = record.deployment;
    if (!d.owners.includes(ownerKeyHash)) return false;
    const s = ulyssesScripts(d);
    if (s.walletAddress !== record.scripts.walletAddress) return false;
    const [walletUtxos, limitsUtxos] = await Promise.all([
      provider.fetchAddressUTxOs(s.walletAddress, s.walletUnit),
      provider.fetchAddressUTxOs(s.limitsAddress, s.limitsUnit),
    ]);
    const holds = (u: { output: { amount: { unit: string; quantity: string }[] } }, unit: string) =>
      u.output.amount.some((a) => a.unit === unit && BigInt(a.quantity) > 0n);
    if (!walletUtxos.some((u) => holds(u, s.walletUnit))) return false;
    const limits = limitsUtxos.find((u) => holds(u, s.limitsUnit));
    if (!limits?.output.plutusData) return false;
    const datum = deserializeDatum<PlutusJson>(limits.output.plutusData);
    const owners = (datum.fields?.[0]?.list ?? []).map((o) => o.bytes ?? "");
    const threshold = Number(datum.fields?.[1]?.int ?? -1);
    const walletHash = datum.fields?.[2]?.bytes ?? "";
    return (
      walletHash === s.walletHash &&
      threshold === d.ownerThreshold &&
      owners.length === d.owners.length &&
      owners.every((o, i) => o === d.owners[i])
    );
  } catch (err) {
    console.error("ulysses: could not verify a registered wallet:", err);
    return false;
  }
}

/** The registered wallets of an owner that verify on chain, one per wallet address. */
export async function ownVerifiedWallets(ownerKeyHash: string, provider: UlyssesProvider): Promise<DeploymentRecord[]> {
  const records = await fetchRegisteredRecords(ownerKeyHash);
  const seen = new Set<string>();
  const unique = records.filter((r) => {
    const address = String(r.scripts.walletAddress);
    if (seen.has(address)) return false;
    seen.add(address);
    return true;
  });
  const checks = await Promise.all(unique.map((r) => verifyOwnRecord(r, ownerKeyHash, provider)));
  return unique.filter((_, i) => checks[i]);
}

/** `/w/<walletAddress>`: the wallet a URL asks for, or null. */
export function walletFromPath(pathname: string): string | null {
  const match = /^\/w\/(addr_test1[0-9a-z]{20,120})\/?$/.exec(pathname);
  return match ? match[1]! : null;
}
