import { KoiosProvider } from "@meshsdk/core";
import type { UlyssesProvider } from "ulysses-off-chain";

// Koios's public preprod API answers CORS preflights but not the actual
// request (verified 2026-12-10), so a direct `new KoiosProvider("preprod")`
// from the browser gets blocked by the browser's own CORS check. Routing
// through /api/chain (same origin — see src/server/chainProxy.ts) sidesteps
// that, and is where an operator's KOIOS_API_KEY is added server side, so
// the key never reaches the browser bundle.
let instance: UlyssesProvider | null = null;

export function getChainProvider(): UlyssesProvider {
  if (!instance) {
    instance = new KoiosProvider(`${window.location.origin}/api/chain`);
  }
  return instance;
}
