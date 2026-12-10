import { KoiosProvider } from "@meshsdk/core";
import type { LeashProvider } from "leash-off-chain";

// Koios's public preprod API answers CORS preflights but not the actual
// request (verified 2026-12-10), so a direct `new KoiosProvider("preprod")`
// from the browser gets blocked by the browser's own CORS check. Routing
// through /api/chain (same origin — see src/server/chainProxy.ts) sidesteps
// that, and is also where a Demeter fallback would plug in server-side
// later, since DEMETER_API_KEY must never reach the browser bundle.
let instance: LeashProvider | null = null;

export function getChainProvider(): LeashProvider {
  if (!instance) {
    instance = new KoiosProvider(`${window.location.origin}/api/chain`);
  }
  return instance;
}
