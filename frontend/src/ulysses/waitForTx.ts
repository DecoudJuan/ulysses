import type { UlyssesProvider } from "ulysses-off-chain";

// Browser-safe counterpart of off-chain/src/node.ts's waitForTx (that one's
// Node-only). Polls until the provider indexes the tx, or the timeout
// passes — the UI shouldn't claim "Aceptada" before the chain confirms it.
export async function waitForTxConfirmation(
  provider: UlyssesProvider,
  txHash: string,
  timeoutMs = 120_000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return true;
    } catch {
      // not indexed yet
    }
    await new Promise((r) => setTimeout(r, 4000));
  }
  return false;
}
