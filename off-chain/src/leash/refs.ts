/**
 * Leash: reference scripts.
 *
 * A wallet with several rules does not fit in one transaction if every script
 * travels in its witness set (the limit is 16 KB). Each script is published
 * once, as the reference script of an output at the `leash_limits` address,
 * whose spend handler always fails: nobody can ever move or replace it. Every
 * later transaction cites it instead of carrying it.
 */
import {
  type BuiltTx,
  output,
  type PlutusScript,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";

import { scriptHash } from "./scripts.js";
import type { LeashContext } from "./wallet.js";

/** Lovelace per byte of a UTxO (Conway `coinsPerUTxOByte`), with margin. */
const LOVELACE_PER_BYTE = 4_310;

/** The script itself, or a citation of its reference UTxO when one exists. */
export type ScriptSource = PlutusScript | { reference: UTxO; scriptHash: string; version: "V3" };

/** Reference-script UTxOs at `address`, by script hash. */
export async function referenceScripts(
  provider: LeashContext["provider"],
  address: string,
): Promise<Map<string, UTxO>> {
  const utxos = await provider.fetchAddressUTxOs(address);
  const refs = new Map<string, UTxO>();
  for (const u of utxos) {
    const hash = u.output.scriptHash;
    if (hash && u.output.scriptRef) {
      refs.set(hash, { ...u, output: { ...u.output, dataHash: undefined } });
    }
  }
  return refs;
}

/** Cite the reference UTxO of `script` if it is published, else attach it. */
export function source(script: PlutusScript, refs: Map<string, UTxO>): ScriptSource {
  const hash = scriptHash(script);
  const ref = refs.get(hash);
  return ref ? { reference: ref, scriptHash: hash, version: "V3" } : script;
}

/**
 * Publish the scripts in `scripts` that are not published yet, two per
 * transaction. Paid by `payer`; returns the hashes of the transactions sent.
 */
export async function publishReferenceScripts(
  ctx: Pick<LeashContext, "provider" | "network">,
  p: {
    payer: TxWallet;
    address: string;
    scripts: PlutusScript[];
    send: (built: BuiltTx) => Promise<string>;
  },
): Promise<string[]> {
  const existing = await referenceScripts(ctx.provider, p.address);
  const unique = new Map(p.scripts.map((s) => [scriptHash(s), s]));
  const missing = [...unique].filter(([hash]) => !existing.has(hash)).map(([, s]) => s);
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const sent: string[] = [];
  for (let i = 0; i < missing.length; i += 2) {
    const batch = missing.slice(i, i + 2);
    const parts = batch.map((script) =>
      output({
        address: p.address,
        value: { lovelace: BigInt(Math.ceil((script.code.length / 2 + 300) * LOVELACE_PER_BYTE)) },
        scriptRef: script,
      }),
    );
    sent.push(await p.send(await builder.build(parts, { payer: p.payer })));
  }
  return sent;
}
