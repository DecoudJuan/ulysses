/**
 * Ulysses: read a Cardano transaction straight from its bytes.
 *
 * Whoever is asked to sign or to accept a transaction must not trust what the
 * sender says it does. This module decodes the CBOR itself and reports where
 * the value goes, who has to sign and who already did. It has no Cardano
 * library behind it (only blake2b and bech32), so it runs the same in the web
 * app, in the MCP server and in a Cloudflare Worker.
 *
 * It reads; it never builds. Anything it does not understand makes it throw.
 */
import { blake2b } from "@noble/hashes/blake2b";
import { bech32 } from "bech32";

// ------------------------------------------------------------------- CBOR

export type Cbor = bigint | Uint8Array | string | Cbor[] | CborMap | boolean | null | number;
/** A CBOR map as its entries, in order: keys need not be strings. */
export type CborMap = { entries: [Cbor, Cbor][] };

const MAX_DEPTH = 64;

/** Decode one CBOR item at `pos`. Tags are read through: only their content is returned. */
export function decodeCbor(bytes: Uint8Array, pos = 0, depth = 0): { value: Cbor; end: number } {
  if (depth > MAX_DEPTH) throw new Error("CBOR nested too deep");
  if (pos >= bytes.length) throw new Error("CBOR ends early");
  const head = bytes[pos]!;
  const major = head >> 5;
  const info = head & 31;
  let at = pos + 1;

  let arg = 0n;
  let indefinite = false;
  if (info < 24) arg = BigInt(info);
  else if (info <= 27) {
    const size = 1 << (info - 24);
    if (at + size > bytes.length) throw new Error("CBOR ends early");
    for (let i = 0; i < size; i++) arg = (arg << 8n) | BigInt(bytes[at + i]!);
    at += size;
  } else if (info === 31 && major >= 2 && major <= 5) indefinite = true;
  else if (!(major === 7 && info === 31)) throw new Error("CBOR: bad length");

  const isBreak = () => {
    if (at >= bytes.length) throw new Error("CBOR ends early");
    return bytes[at] === 0xff;
  };
  const count = () => {
    if (arg > BigInt(bytes.length)) throw new Error("CBOR: length beyond the data");
    return Number(arg);
  };

  switch (major) {
    case 0:
      return { value: arg, end: at };
    case 1:
      return { value: -1n - arg, end: at };
    case 2:
    case 3: {
      let chunk: Uint8Array;
      if (indefinite) {
        const parts: Uint8Array[] = [];
        while (!isBreak()) {
          const part = decodeCbor(bytes, at, depth + 1);
          const piece = typeof part.value === "string" ? new TextEncoder().encode(part.value) : part.value;
          if (!(piece instanceof Uint8Array)) throw new Error("CBOR: bad chunk");
          parts.push(piece);
          at = part.end;
        }
        at += 1;
        chunk = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
        let offset = 0;
        for (const p of parts) {
          chunk.set(p, offset);
          offset += p.length;
        }
      } else {
        const size = count();
        if (at + size > bytes.length) throw new Error("CBOR ends early");
        chunk = bytes.subarray(at, at + size);
        at += size;
      }
      return { value: major === 2 ? chunk : new TextDecoder().decode(chunk), end: at };
    }
    case 4: {
      const items: Cbor[] = [];
      const more = indefinite ? () => !isBreak() : ((n) => () => items.length < n)(count());
      while (more()) {
        const item = decodeCbor(bytes, at, depth + 1);
        items.push(item.value);
        at = item.end;
      }
      return { value: items, end: indefinite ? at + 1 : at };
    }
    case 5: {
      const entries: [Cbor, Cbor][] = [];
      const more = indefinite ? () => !isBreak() : ((n) => () => entries.length < n)(count());
      while (more()) {
        const key = decodeCbor(bytes, at, depth + 1);
        const value = decodeCbor(bytes, key.end, depth + 1);
        entries.push([key.value, value.value]);
        at = value.end;
      }
      return { value: { entries }, end: indefinite ? at + 1 : at };
    }
    case 6:
      return decodeCbor(bytes, at, depth + 1);
    default:
      if (info === 20) return { value: false, end: at };
      if (info === 21) return { value: true, end: at };
      if (info === 22 || info === 23) return { value: null, end: at };
      // Floats never appear where this module looks; keep the raw argument.
      return { value: Number(arg), end: at };
  }
}

// ------------------------------------------------------------------- helpers

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) throw new Error("Not hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

/** The raw bytes of a bech32 Cardano address, in hex. */
export function addressToHex(address: string): string {
  const { words } = bech32.decode(address.trim(), 200);
  return bytesToHex(Uint8Array.from(bech32.fromWords(words)));
}

/** A bech32 address from its raw bytes (the network is in the header byte). */
export function addressFromHex(hex: string): string {
  const bytes = hexToBytes(hex);
  const mainnet = (bytes[0]! & 0x0f) === 1;
  const stake = bytes[0]! >> 4 >= 14;
  const prefix = (stake ? "stake" : "addr") + (mainnet ? "" : "_test");
  return bech32.encode(prefix, bech32.toWords(bytes), 200);
}

/** The hash of a verification key, as the ledger names a signer. */
export function keyHash(vkeyHex: string): string {
  return bytesToHex(blake2b(hexToBytes(vkeyHex), { dkLen: 28 }));
}

const isMap = (c: Cbor | undefined): c is CborMap =>
  typeof c === "object" && c !== null && !(c instanceof Uint8Array) && !Array.isArray(c);
const get = (map: CborMap, key: bigint) => map.entries.find(([k]) => k === key)?.[1];
const hex = (c: Cbor | undefined) => {
  if (!(c instanceof Uint8Array)) throw new Error("Expected bytes");
  return bytesToHex(c);
};
const int = (c: Cbor | undefined) => {
  if (typeof c !== "bigint") throw new Error("Expected an integer");
  return c;
};

// ------------------------------------------------------------------- the view

export interface TxOutputView {
  /** Bech32 address. */
  address: string;
  lovelace: bigint;
  /** Native tokens as `policy + name` (hex) and quantity. */
  tokens: { unit: string; quantity: bigint }[];
  /** The output carries a datum (hash or inline) or a reference script. */
  hasDatum: boolean;
}

export interface TxView {
  /** blake2b-256 of the body bytes: the id the chain will know it by. */
  hash: string;
  inputs: { txHash: string; index: number }[];
  outputs: TxOutputView[];
  fee: bigint;
  /** Last slot the transaction is valid in, if it has one. */
  validUntilSlot: bigint | null;
  /** Key hashes the body requires a signature from. */
  requiredSigners: string[];
  /** Keys that signed already: only those whose signature verifies. */
  signedBy: string[];
  /** Whether the body mints or burns, and how many certificates and withdrawals it has. */
  mints: boolean;
  certificates: number;
  withdrawals: number;
  /** Size of the whole transaction in bytes. */
  size: number;
}

function outputView(raw: Cbor): TxOutputView {
  let address: Cbor | undefined;
  let value: Cbor | undefined;
  let hasDatum: boolean;
  if (Array.isArray(raw)) {
    [address, value] = raw;
    hasDatum = raw.length > 2;
  } else if (isMap(raw)) {
    address = get(raw, 0n);
    value = get(raw, 1n);
    hasDatum = get(raw, 2n) !== undefined || get(raw, 3n) !== undefined;
  } else throw new Error("Bad output");

  const tokens: TxOutputView["tokens"] = [];
  let lovelace: bigint;
  if (Array.isArray(value)) {
    lovelace = int(value[0]);
    const assets = value[1];
    if (!isMap(assets)) throw new Error("Bad value");
    for (const [policy, names] of assets.entries) {
      if (!isMap(names)) throw new Error("Bad value");
      for (const [name, quantity] of names.entries) tokens.push({ unit: hex(policy) + hex(name), quantity: int(quantity) });
    }
  } else lovelace = int(value);
  return { address: addressFromHex(hex(address)), lovelace, tokens, hasDatum };
}

async function verifies(vkey: Uint8Array, signature: Uint8Array, message: Uint8Array): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey("raw", vkey as never, { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, signature as never, message as never);
  } catch {
    return false;
  }
}

/** Decode a transaction (CBOR hex), signed or not. Throws if it is not one. */
export async function viewTx(txHex: string): Promise<TxView> {
  const bytes = hexToBytes(txHex);
  // A transaction is an array of four: body, witness set, validity, auxiliary data.
  if (bytes[0] !== 0x84) throw new Error("Not a Cardano transaction");
  const body = decodeCbor(bytes, 1);
  const witnessSet = decodeCbor(bytes, body.end);
  const rest = decodeCbor(bytes, decodeCbor(bytes, witnessSet.end).end);
  if (rest.end !== bytes.length) throw new Error("Trailing bytes after the transaction");
  if (!isMap(body.value) || !isMap(witnessSet.value)) throw new Error("Not a Cardano transaction");

  const digest = blake2b(bytes.subarray(1, body.end), { dkLen: 32 });
  const list = (c: Cbor | undefined): Cbor[] => (c === undefined ? [] : Array.isArray(c) ? c : []);

  const signedBy: string[] = [];
  for (const witness of list(get(witnessSet.value, 0n))) {
    if (!Array.isArray(witness)) continue;
    const [vkey, signature] = witness;
    if (!(vkey instanceof Uint8Array) || !(signature instanceof Uint8Array)) continue;
    if (await verifies(vkey, signature, digest)) signedBy.push(keyHash(bytesToHex(vkey)));
  }

  const ttl = get(body.value, 3n);
  const mint = get(body.value, 9n);
  const withdrawals = get(body.value, 5n);
  return {
    hash: bytesToHex(digest),
    inputs: list(get(body.value, 0n)).map((i) => {
      if (!Array.isArray(i)) throw new Error("Bad input");
      return { txHash: hex(i[0]), index: Number(int(i[1])) };
    }),
    outputs: list(get(body.value, 1n)).map(outputView),
    fee: int(get(body.value, 2n)),
    validUntilSlot: ttl === undefined ? null : int(ttl),
    requiredSigners: list(get(body.value, 14n)).map(hex),
    signedBy,
    mints: isMap(mint) && mint.entries.length > 0,
    certificates: list(get(body.value, 4n)).length,
    withdrawals: isMap(withdrawals) ? withdrawals.entries.length : 0,
    size: bytes.length,
  };
}

/** What `address` receives in outputs that carry no datum, in lovelace. */
export function paidTo(view: TxView, address: string): bigint {
  const target = addressToHex(address);
  return view.outputs
    .filter((o) => !o.hasDatum && addressToHex(o.address) === target)
    .reduce((sum, o) => sum + o.lovelace, 0n);
}
