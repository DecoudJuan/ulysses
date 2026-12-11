import { SLOT_CONFIG_NETWORK, slotToBeginUnixTime } from "@meshsdk/core";
import { viewTx } from "ulysses-off-chain";

/**
 * When a prepared transaction stops being valid (ms), from its own bytes: the
 * ledger refuses it from the start of its TTL slot on. That moment already
 * includes every cut the builder applied (10-minute window, end of the
 * period, close of a §10 window, §12 expiry). null when it has no TTL.
 */
export function validUntilFromSlot(slot: bigint | null): number | null {
  if (slot === null) return null;
  return slotToBeginUnixTime(Number(slot), SLOT_CONFIG_NETWORK.preprod);
}

/** The same, decoded from a transaction's CBOR hex. null if it can't be read. */
export async function txValidUntil(txHex: string): Promise<number | null> {
  try {
    return validUntilFromSlot((await viewTx(txHex)).validUntilSlot);
  } catch {
    return null;
  }
}

/** Expired a few seconds early: signing in Lace and reaching a block take time. */
export const EXPIRY_MARGIN_MS = 15_000;

export function isApprovalExpired(validUntil: number | null | undefined, now: number): boolean {
  return validUntil !== null && validUntil !== undefined && now >= validUntil - EXPIRY_MARGIN_MS;
}

/** "14:59", in the browser's time zone. */
export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}
