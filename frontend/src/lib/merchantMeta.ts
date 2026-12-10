import { DEMO_SERVICES } from "../leash/demoServices";

export interface MerchantMeta {
  name: string;
  category: string;
}

const STORAGE_KEY = "leash.merchantMeta.v1";

const SEED: Record<string, MerchantMeta> = Object.fromEntries(
  Object.values(DEMO_SERVICES).map((s) => [s.address, { name: s.name, category: s.category }]),
);

function load(): Record<string, MerchantMeta> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...SEED, ...JSON.parse(raw) } : { ...SEED };
  } catch {
    return { ...SEED };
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
