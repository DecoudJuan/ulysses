import type { BrowserWallet } from "@meshsdk/core";
import { isMockTx } from "../leash/mock";

// Mirrors the agent's own isMockTx branch in executeLeashTool.ts: until the
// real off-chain builder lands, every unsigned tx is a `mock:` placeholder
// that nothing can actually sign, so owner actions short-circuit the same
// way the agent's payments do rather than handing Lace malformed CBOR.
export async function signAndSubmitAsOwner(
  wallet: BrowserWallet,
  unsignedTx: string,
): Promise<{ mock: true } | { mock: false; txHash: string }> {
  if (isMockTx(unsignedTx)) return { mock: true };
  const signed = await wallet.signTx(unsignedTx, false);
  const txHash = await wallet.submitTx(signed);
  return { mock: false, txHash };
}
