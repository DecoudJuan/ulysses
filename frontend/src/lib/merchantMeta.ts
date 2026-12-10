export interface MerchantMeta {
  name: string;
  category: string;
}

const STORAGE_KEY = "ulysses.merchantMeta.v1";

// Seeded once from the loaded deployment's named `merchants` map (clima-api,
// datos-api, gpu-api) — see src/ulysses/deployment.ts. Starts empty so the app
// never shows stale names before a deployment has loaded.
let seed: Record<string, MerchantMeta> = {};

export function seedMerchantMetaFromRecord(merchants: Record<string, string>): void {
  seed = Object.fromEntries(
    Object.entries(merchants).map(([name, address]) => [address, { name, category: name }]),
  );
}

function load(): Record<string, MerchantMeta> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...seed, ...JSON.parse(raw) } : { ...seed };
  } catch {
    return { ...seed };
  }
}

function save(all: Record<string, MerchantMeta>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Best-effort only — display metadata, not wallet state.
  }
}

export function getMerchantMeta(address: string): MerchantMeta | null {
  return load()[address] ?? null;
}

export function setMerchantMeta(address: string, meta: MerchantMeta): void {
  const all = load();
  all[address] = meta;
  save(all);
}

export function removeMerchantMeta(address: string): void {
  const all = load();
  delete all[address];
  save(all);
}
