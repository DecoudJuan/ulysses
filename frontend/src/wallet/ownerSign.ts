import type { BuiltTx } from "@meshsdk/core";

// The owner's Lace wallet is the `payer` buildUpdateRules/buildClose built
// with, so `.sign()` with no args asks it directly via CIP-30.
export async function signAndSubmitAsOwner(built: BuiltTx): Promise<string> {
  await built.sign();
  await built.submit();
  return built.txHash;
}
