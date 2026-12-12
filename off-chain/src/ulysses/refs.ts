/**
 * Ulysses: reference scripts.
 *
 * A wallet with several rules does not fit in one transaction if every script
 * travels in its witness set (the limit is 16 KB). Each script is published
 * once, as the reference script of an output at the `ulysses_limits` address,
 * whose spend handler always fails: nobody can ever move or replace it. Every
 * later transaction cites it instead of carrying it.
 */
import {
  type BuiltTx,
  deserializeDatum,
  hexToString,
  mConStr0,
  output,
  type PlutusScript,
  TxBuilder,
  type TxWallet,
  stringToHex,
  type UTxO,
} from "@meshsdk/core";

import { type UlyssesScripts, type Rule, scriptHash } from "./scripts.js";
import type { UlyssesContext } from "./wallet.js";

/** Lovelace per byte of a UTxO (Conway `coinsPerUTxOByte`), with margin. */
export const LOVELACE_PER_BYTE = 4_310;

/** The script itself, or a citation of its reference UTxO when one exists. */
export type ScriptSource = PlutusScript | { reference: UTxO; scriptHash: string; version: "V3" };

/** Reference-script UTxOs at `address`, by script hash. */
export async function referenceScripts(
  provider: UlyssesContext["provider"],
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
  ctx: Pick<UlyssesContext, "provider" | "network">,
  p: {
    payer: TxWallet;
    address: string;
    scripts: PlutusScript[];
    /** Rule descriptors to store next to their scripts (see `discoverRules`). */
    rules?: Rule[];
    scriptsOf?: UlyssesScripts;
    send: (built: BuiltTx) => Promise<string>;
  },
): Promise<string[]> {
  const existing = await referenceScripts(ctx.provider, p.address);
  const described = new Map<string, Rule>();
  for (const rule of p.rules ?? []) {
    if (!p.scriptsOf) throw new Error("Pass scriptsOf with rules");
    described.set(p.scriptsOf.ruleHash(rule), rule);
  }
  const all = [...p.scripts, ...(p.rules ?? []).map((r) => p.scriptsOf!.ruleScript(r))];
  const unique = new Map(all.map((s) => [scriptHash(s), s]));
  // A rule that has a descriptor is (re)published until a copy carries it.
  const missing = [...unique]
    .filter(([hash]) => !existing.has(hash) || (described.has(hash) && !existing.get(hash)!.output.plutusData))
    .map(([, s]) => s);
  const builder = new TxBuilder({ network: ctx.network, provider: ctx.provider });
  const sent: string[] = [];
  for (let i = 0; i < missing.length; i += 2) {
    const batch = missing.slice(i, i + 2);
    const parts = batch.map((script) =>
      output({
        address: p.address,
        // Script bytes plus room for the output, its address and the descriptor datum.
        value: { lovelace: BigInt(Math.ceil((script.code.length / 2 + 1_000) * LOVELACE_PER_BYTE)) },
        scriptRef: script,
        ...(described.has(scriptHash(script))
          ? { datum: { type: "inline" as const, data: ruleToData(described.get(scriptHash(script))!) } }
          : {}),
      }),
    );
    sent.push(await p.send(await builder.build(parts, { payer: p.payer })));
  }
  return sent;
}

/** A rule descriptor as Plutus data: its JSON in chunks of at most 64 bytes. */
function ruleToData(rule: Rule) {
  const hex = stringToHex(JSON.stringify(rule));
  const chunks: string[] = [];
  for (let i = 0; i < hex.length; i += 128) chunks.push(hex.slice(i, i + 128));
  return mConStr0([chunks]);
}

type PlutusJson = { fields?: { list?: { bytes?: string }[] }[] };

function ruleFromDatum(cbor: string): Rule | null {
  try {
    const json = deserializeDatum<PlutusJson>(cbor);
    const hex = (json.fields?.[0]?.list ?? []).map((c) => c.bytes ?? "").join("");
    return JSON.parse(hexToString(hex)) as Rule;
  } catch {
    return null;
  }
}

/**
 * Every rule ever published for this wallet, recovered from the chain: the
 * descriptor stored next to each reference script, kept only if it hashes to
 * that very script. Anyone can write a datum at that address, so the hash
 * check is what makes the descriptor trustworthy.
 */
export async function publishedRules(
  provider: UlyssesContext["provider"],
  s: UlyssesScripts,
): Promise<Map<string, Rule>> {
  const found = new Map<string, Rule>();
  for (const u of await provider.fetchAddressUTxOs(s.limitsAddress)) {
    const hash = u.output.scriptHash;
    if (!hash || !u.output.plutusData) continue;
    const rule = ruleFromDatum(u.output.plutusData);
    if (rule && s.ruleHash(rule) === hash) found.set(hash, rule);
  }
  for (const rule of s.requiredRules) found.set(s.ruleHash(rule), rule);
  return found;
}
