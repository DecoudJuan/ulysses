import type { Rule } from "ulysses-off-chain";

// Freezing isn't a flag: it's an extra, dormant "merchants: []" rule that
// every payment must also pass — since it allows no address, nothing can
// leave while it's there. Unfreezing removes that rule, restoring whatever
// merchant list was already active. See off-chain/src/ulysses/wallet.ts's
// readWallet: `frozen` is derived the same way (any merchants rule with an
// empty list).
export function freezeRules(current: Rule[]): Rule[] {
  return [...current, { kind: "merchants", merchants: [] }];
}

export function unfreezeRules(current: Rule[]): Rule[] {
  return current.filter((r) => !(r.kind === "merchants" && r.merchants.length === 0));
}

export function withCap(current: Rule[], ada: number): Rule[] {
  const hasCap = current.some((r) => r.kind === "cap");
  if (!hasCap) return [...current, { kind: "cap", ada }];
  return current.map((r) => (r.kind === "cap" ? { kind: "cap", ada } : r));
}

export function withAddedMerchant(current: Rule[], address: string): Rule[] {
  let replaced = false;
  const next = current.map((r): Rule => {
    if (r.kind === "merchants" && r.merchants.length > 0) {
      replaced = true;
      return { kind: "merchants", merchants: [...r.merchants, address] };
    }
    return r;
  });
  return replaced ? next : [...next, { kind: "merchants", merchants: [address] }];
}
