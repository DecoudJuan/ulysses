import type { Rule } from "ulysses-off-chain";
import { UserFacingError } from "../lib/userMessage";

// Freezing isn't a flag: it's an extra, dormant "merchants: []" rule that
// every payment must also pass — since it allows no address, nothing can
// leave while it's there. Unfreezing removes that rule, restoring whatever
// merchant list was already active. See off-chain/src/ulysses/wallet.ts's
// readWallet: `frozen` is derived the same way (any merchants rule with an
// empty list).
export function isFrozenRules(current: Rule[]): boolean {
  return current.some((r) => r.kind === "merchants" && r.merchants.length === 0);
}

/** Whether some merchant list allows at least one address (§2 really applies). */
export function hasMerchantList(current: Rule[]): boolean {
  return current.some((r) => r.kind === "merchants" && r.merchants.length > 0);
}

/** Adds the freeze rule; already frozen stays as is (a second empty rule only makes the factory refuse). */
export function freezeRules(current: Rule[]): Rule[] {
  if (isFrozenRules(current)) return current;
  return [...current, { kind: "merchants", merchants: [] }];
}

/**
 * Drops the freeze rule. Refuses when no merchant list would remain: the
 * chain would then let the agent pay any address (within the cap).
 */
export function unfreezeRules(current: Rule[]): Rule[] {
  const next = current.filter((r) => !(r.kind === "merchants" && r.merchants.length === 0));
  if (!hasMerchantList(next)) {
    throw new UserFacingError(
      "No se puede descongelar: la wallet no tiene comercios en la lista y el agente podría pagarle a cualquiera. Agregá un comercio en Ajustes y después descongelá.",
    );
  }
  return next;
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
      // No slot on purpose: a rule kept in place cannot change its data, so
      // a changed list moves to a free slot, which the builder assigns.
      return { kind: "merchants", merchants: [...r.merchants, address] };
    }
    return r;
  });
  return replaced ? next : [...next, { kind: "merchants", merchants: [address] }];
}

/** Takes a merchant out of the active (non-empty) list; the freeze rule is left alone. */
export function withoutMerchant(current: Rule[], address: string): Rule[] {
  return current.map((r): Rule =>
    r.kind === "merchants" && r.merchants.includes(address)
      ? // A changed list goes to a free slot (see withAddedMerchant).
        { kind: "merchants", merchants: r.merchants.filter((m) => m !== address) }
      : r,
  );
}

/** Sets the per-payment cap (a value from the factory menu), or drops the clause with null. */
export function withPaymentCap(current: Rule[], ada: number | null): Rule[] {
  const rest = current.filter((r) => r.kind !== "paymentCap");
  return ada === null ? rest : [...rest, { kind: "paymentCap", ada }];
}

/**
 * Sets each merchant's own cap per period (whole tADA), or drops the clause
 * with an empty list. No slot: changed caps move to the free instance, as a
 * changed merchant list does.
 */
export function withMerchantCaps(current: Rule[], caps: { merchant: string; ada: number }[]): Rule[] {
  const rest = current.filter((r) => r.kind !== "merchantCaps");
  return caps.length === 0 ? rest : [...rest, { kind: "merchantCaps", caps }];
}

/** Sets the daily payment window (one of the factory menu, UTC hours), or drops the clause with null. */
export function withHours(current: Rule[], w: { fromHour: number; toHour: number } | null): Rule[] {
  const rest = current.filter((r) => r.kind !== "hours");
  return w === null ? rest : [...rest, { kind: "hours", fromHour: w.fromHour, toHour: w.toHour }];
}

/** Sets the most payments per period (a value from the factory menu), or drops the clause with null. */
export function withPaymentCount(current: Rule[], max: number | null): Rule[] {
  const rest = current.filter((r) => r.kind !== "payCount");
  return max === null ? rest : [...rest, { kind: "payCount", max }];
}

/**
 * Sets the date the agent's key expires (POSIX ms), or drops the clause with
 * null. No slot: a new date moves to the free instance, as changed caps do.
 */
export function withExpiry(current: Rule[], untilMs: number | null): Rule[] {
  const rest = current.filter((r) => r.kind !== "expiry");
  return untilMs === null ? rest : [...rest, { kind: "expiry", untilMs }];
}

/** Sets the big-payment threshold (a value from the factory menu), or drops the clause with null. */
export function withApprovalThreshold(current: Rule[], ada: number | null): Rule[] {
  const rest = current.filter((r) => r.kind !== "bigPayment");
  return ada === null ? rest : [...rest, { kind: "bigPayment", thresholdAda: ada }];
}
