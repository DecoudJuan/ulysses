import { deserializeAddress, MeshWallet } from "@meshsdk/core";

/**
 * The agent key file `ulysses-wallet create` leaves at ~/.ulysses/agent.key
 * (off-chain/src/config.ts, initConfig): the agent's recovery phrase, words
 * separated by spaces, and a newline. Nothing else. Read here exactly as the
 * CLI reads it (readKeyFile): trimmed, split on whitespace, at least 12 words.
 */

/** A real agent.key is a few hundred bytes; anything far larger is another file. */
export const AGENT_KEY_MAX_BYTES = 4096;
const PHRASE_LENGTHS = new Set([12, 15, 18, 21, 24]);

/** Where an own wallet's agent key lives in this browser. Never in a URL, never sent. */
export const agentKeyStorageKey = (walletAddress: string) => `ulysses.agentKey.${walletAddress}`;

export const KEY_ERRORS = {
  empty: "El archivo está vacío. Elegí agent.key, dentro de la carpeta .ulysses.",
  config: "Ese archivo es la configuración (config.json), no la llave. Elegí agent.key, en la misma carpeta.",
  notPhrase: "Ese archivo no tiene una llave de agente. Elegí agent.key, el que creó ulysses-wallet create.",
  mismatch:
    "Esa llave no es la del agente de esta wallet. Si creaste la wallet en otra computadora, usá el agent.key de esa computadora. No guardamos nada.",
  chain: "No pudimos leer la red para comprobar la llave. Probá de nuevo en un momento.",
} as const;

export const tooBig = (bytes: number) =>
  `Ese archivo pesa ${Math.ceil(bytes / 1024)} KB y agent.key pesa menos de 1 KB. Elegí agent.key, dentro de la carpeta .ulysses.`;

export type ParseResult = { ok: true; words: string[] } | { ok: false; error: string };

/** The recovery phrase in an agent.key file's text, or why it is not one. */
export function parseAgentKeyFile(text: string): ParseResult {
  const body = text.replace(/^﻿/, "").trim();
  if (!body) return { ok: false, error: KEY_ERRORS.empty };
  if (body.startsWith("{")) return { ok: false, error: KEY_ERRORS.config };
  const words = body.split(/\s+/);
  if (!PHRASE_LENGTHS.has(words.length) || !words.every((w) => /^[a-z]+$/.test(w))) {
    return { ok: false, error: KEY_ERRORS.notPhrase };
  }
  return { ok: true, words };
}

/** The address and payment key hash of a recovery phrase, as the CLI computes them (walletFromMnemonic). Offline. */
export async function agentIdentityOf(words: string[], networkId: 0 | 1 = 0): Promise<{ address: string; keyHash: string }> {
  const wallet = new MeshWallet({ networkId, key: { type: "mnemonic", words } });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  return { address, keyHash: deserializeAddress(address).pubKeyHash };
}

/** The payment key hash of a recovery phrase. Offline. */
export async function agentKeyHashOf(words: string[], networkId: 0 | 1 = 0): Promise<string> {
  return (await agentIdentityOf(words, networkId)).keyHash;
}

/** agent.key exactly as the CLI writes it: the phrase and a newline. */
export const agentKeyFileText = (words: readonly string[]) => words.join(" ") + "\n";

export type CheckResult = { ok: true; words: string[]; keyHash: string } | { ok: false; error: string };

/**
 * Accepts the file only when its key is one the wallet lets pay: `allowed` is
 * the agent key hashes read from the chain. Anything else is refused.
 */
export async function checkAgentKeyFile(
  text: string,
  allowed: readonly string[],
  derive: (words: string[]) => Promise<string> = agentKeyHashOf,
): Promise<CheckResult> {
  const parsed = parseAgentKeyFile(text);
  if (!parsed.ok) return parsed;
  let keyHash: string;
  try {
    keyHash = await derive(parsed.words);
  } catch {
    return { ok: false, error: KEY_ERRORS.notPhrase };
  }
  if (!allowed.includes(keyHash)) return { ok: false, error: KEY_ERRORS.mismatch };
  return { ok: true, words: parsed.words, keyHash };
}
