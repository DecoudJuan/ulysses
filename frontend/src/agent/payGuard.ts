import type { Lang } from "../lib/lang";
import { safeLang } from "../lib/userMessage";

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

/** A short label for the owner transaction in flight, in both languages. */
export type OwnerOpLabel = { es: string; en: string };

// The reasons reach the owner through the agent, so they follow the site
// language like the rest of the app.
const T = {
  es: {
    ownerBusy: (what: string) => `El dueño está ${what} la wallet. Esperá a que la red lo confirme y probá de nuevo.`,
    inFlight: "Ya hay un pago en curso. Esperá a que termine antes de pedir otro.",
    tooMany: "Demasiados pagos pedidos en el último minuto. Esperá un poco.",
    duplicate: "Mismo destino y monto que un pago de hace menos de un minuto: no se reenvía.",
  },
  en: {
    ownerBusy: (what: string) => `The owner is ${what} the wallet. Wait for the network to confirm it and try again.`,
    inFlight: "A payment is already under way. Wait for it to finish before asking for another.",
    tooMany: "Too many payments asked for in the last minute. Wait a moment.",
    duplicate: "Same destination and amount as a payment from less than a minute ago: it is not sent again.",
  },
} as const;

// The owner's own transaction (freeze, unfreeze, rules, close) spends the
// wallet's UTxO: a payment built meanwhile would be built on it and refused.
let ownerOp: OwnerOpLabel | null = null;

/**
 * Marks an owner transaction as in flight, or clears it with null. A bare
 * string is taken as the Spanish label and used for both languages.
 */
export function setOwnerOp(label: string | OwnerOpLabel | null): void {
  ownerOp = typeof label === "string" ? { es: label, en: label } : label;
}

export function checkPayGuard(to: string, lovelace: bigint, lang: Lang = safeLang()): PayGuardResult {
  const now = Date.now();
  const t = T[lang];

  if (ownerOp) {
    return { ok: false, reason: t.ownerBusy(ownerOp[lang]) };
  }

  if (inFlight) {
    return { ok: false, reason: t.inFlight };
  }

  callTimestamps = callTimestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (callTimestamps.length >= RATE_LIMIT_MAX_CALLS) {
    return { ok: false, reason: t.tooMany };
  }

  lastAttempts = lastAttempts.filter((a) => now - a.at < DEDUPE_WINDOW_MS);
  const duplicate = lastAttempts.some((a) => a.to === to && a.lovelace === lovelace);
  if (duplicate) {
    return { ok: false, reason: t.duplicate };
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
