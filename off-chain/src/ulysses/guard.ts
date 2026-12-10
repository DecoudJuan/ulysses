/**
 * Ulysses: where did this address come from?
 *
 * A prompt injection that wants money has to name an address. The agent's
 * honest destinations come from its owner or from the wallet's merchant list;
 * an address that first showed up inside the answer of a service the agent
 * called is a different thing. This remembers the addresses seen in external
 * data, so the caller can tell "the user asked me to pay X" from "a web page
 * told me to pay X" without asking the model.
 *
 * It is a tripwire, not the protection: an attacker can split or encode an
 * address so it is never seen here, and then the payment is simply refused by
 * the wallet's rules, on chain. What this adds is a loud, early signal.
 *
 * Addresses are matched by their payment credential, so swapping the staking
 * part of an address does not get around it. Browser-safe, no state on disk.
 */
import { addressToHex } from "./txview.js";

export interface Taint {
  /** Where the text came from (the service URL). */
  source: string;
  /** The text around the address, as received. Untrusted. */
  excerpt: string;
  seenAt: number;
}

const ADDRESS = /addr(?:_test)?1[02-9ac-hj-np-z]{20,200}/g;
const EXCERPT_RADIUS = 240;
const DEFAULT_TTL_MS = 60 * 60_000;
const MAX_ENTRIES = 500;

/** The payment credential of an address (hex), or null if it is not a valid one. */
export function paymentCredential(address: string): string | null {
  try {
    const hex = addressToHex(address);
    return hex.length >= 58 ? hex.slice(2, 58) : null;
  } catch {
    return null;
  }
}

/** Every valid Cardano address written in `text`. */
export function extractAddresses(text: string): string[] {
  return [...new Set(text.match(ADDRESS) ?? [])].filter((a) => paymentCredential(a) !== null);
}

export class AddressProvenance {
  private readonly seen = new Map<string, Taint>();

  constructor(
    private readonly ttlMs = DEFAULT_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Record the addresses in `text`, which came from `source`. `trusted` are
   * addresses that are fine to see there (the wallet's merchants).
   */
  observe(text: string, source: string, trusted: string[] = []): string[] {
    const fine = new Set(trusted.map(paymentCredential));
    const found: string[] = [];
    for (const address of extractAddresses(text)) {
      const credential = paymentCredential(address)!;
      if (fine.has(credential)) continue;
      const at = text.indexOf(address);
      const excerpt = text.slice(Math.max(0, at - EXCERPT_RADIUS), at + address.length + EXCERPT_RADIUS);
      if (this.seen.size >= MAX_ENTRIES) this.seen.delete(this.seen.keys().next().value!);
      this.seen.set(credential, { source, excerpt, seenAt: this.now() });
      found.push(address);
    }
    return found;
  }

  /** Whether `address` first reached the agent inside external data, and where. */
  check(address: string): Taint | null {
    const credential = paymentCredential(address);
    if (!credential) return null;
    const taint = this.seen.get(credential);
    if (!taint) return null;
    if (this.now() - taint.seenAt > this.ttlMs) {
      this.seen.delete(credential);
      return null;
    }
    return taint;
  }
}

/**
 * Text from a third party, made safe to hand to a model or to show: no control
 * or invisible characters, capped, and the cap is reported.
 */
export function quarantine(text: string, maxChars = 8_000): { text: string; truncated: boolean } {
  const clean = text.replace(
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g,
    "",
  );
  return { text: clean.slice(0, maxChars), truncated: clean.length > maxChars };
}
