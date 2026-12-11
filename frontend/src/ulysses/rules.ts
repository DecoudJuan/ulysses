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
      // Keep the rule's slot: the slot is the script, the list is its data.
      return { ...r, merchants: [...r.merchants, address] };
    }
    return r;
  });
  return replaced ? next : [...next, { kind: "merchants", merchants: [address] }];
}

/** Takes a merchant out of the active (non-empty) list; the freeze rule is left alone. */
export function withoutMerchant(current: Rule[], address: string): Rule[] {
  return current.map((r): Rule =>
    r.kind === "merchants" && r.merchants.includes(address)
      ? { ...r, merchants: r.merchants.filter((m) => m !== address) }
      : r,
  );
}

/** Sets the big-payment threshold (a value from the factory menu), or drops the clause with null. */
export function withApprovalThreshold(current: Rule[], ada: number | null): Rule[] {
  const rest = current.filter((r) => r.kind !== "bigPayment");
  return ada === null ? rest : [...rest, { kind: "bigPayment", thresholdAda: ada }];
}
