// D23: spam/loop guards for the pay tool. One module-level instance per tab,
// which matches "un solo pago en vuelo **por wallet**" for the single demo
// wallet this session drives.
const DEDUPE_WINDOW_MS = 60_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_CALLS = 5;

let inFlight = false;
let lastAttempts: { to: string; lovelace: bigint; at: number }[] = [];
let callTimestamps: number[] = [];

export type PayGuardResult = { ok: true } | { ok: false; reason: string };

// The owner's own transaction (freeze, unfreeze, rules, close) spends the
// wallet's UTxO: a payment built meanwhile would be built on it and refused.
let ownerOp: string | null = null;

/** Marks an owner transaction as in flight (a short Spanish label), or clears it with null. */
export function setOwnerOp(label: string | null): void {
  ownerOp = label;
}

export function checkPayGuard(to: string, lovelace: bigint): PayGuardResult {
  const now = Date.now();

  if (ownerOp) {
    return {
      ok: false,
      reason: `El dueño está ${ownerOp} la wallet. Esperá a que la red lo confirme y probá de nuevo.`,
    };
  }

  if (inFlight) {
    return { ok: false, reason: "Ya hay un pago en curso. Esperá a que termine antes de pedir otro." };
  }

  callTimestamps = callTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (callTimestamps.length >= RATE_LIMIT_MAX_CALLS) {
    return { ok: false, reason: "Demasiados pagos pedidos en el último minuto. Esperá un poco." };
  }

  lastAttempts = lastAttempts.filter((a) => now - a.at < DEDUPE_WINDOW_MS);
  const duplicate = lastAttempts.some((a) => a.to === to && a.lovelace === lovelace);
  if (duplicate) {
    return {
      ok: false,
      reason: "Mismo destino y monto que un pago de hace menos de un minuto: no se reenvía.",
    };
  }

  return { ok: true };
}

export function beginPay(to: string, lovelace: bigint): void {
  inFlight = true;
  callTimestamps.push(Date.now());
  lastAttempts.push({ to, lovelace, at: Date.now() });
}

export function endPay(): void {
  inFlight = false;
}

/**
 * Records a payment that does not go through runPayment (one waiting for
 * the owner's approval), so the same request is not queued or sent twice.
 */
export function notePayAttempt(to: string, lovelace: bigint): void {
  callTimestamps.push(Date.now());
  lastAttempts.push({ to, lovelace, at: Date.now() });
}

/** A refused payment moved nothing: asking again (after unfreezing, say) is not a duplicate. */
export function forgetPayAttempt(to: string, lovelace: bigint): void {
  lastAttempts = lastAttempts.filter((a) => !(a.to === to && a.lovelace === lovelace));
}

export function isPayInFlight(): boolean {
  return inFlight;
}

export function _resetPayGuard(): void {
  inFlight = false;
  ownerOp = null;
  lastAttempts = [];
  callTimestamps = [];
}
