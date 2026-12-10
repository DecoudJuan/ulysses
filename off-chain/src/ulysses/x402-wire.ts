/**
 * Ulysses: the x402 wire format for Cardano (protocol version 2), with nothing
 * else: no Cardano library, so a server (a Cloudflare Worker) can import it.
 * See x402.ts for the paying side and docs/x402-cardano.md for the proposal.
 */
export const X402_VERSION = 2;
export const X402_SCHEME = "exact";
export const X402_ASSET = "lovelace";
export const HEADER_REQUIRED = "PAYMENT-REQUIRED";
export const HEADER_PAYMENT = "PAYMENT-SIGNATURE";
export const HEADER_RESPONSE = "PAYMENT-RESPONSE";

/** CAIP-2 ids of the Cardano networks (CIP-34: network id and magic). */
const CAIP2 = { mainnet: "cip34:1-764824073", preprod: "cip34:0-1", preview: "cip34:0-2" } as const;

export function x402Network(network: keyof typeof CAIP2): string {
  return CAIP2[network];
}

/** One way a server accepts to be paid. */
export interface PaymentRequirements {
  scheme: string;
  /** CAIP-2 network id. */
  network: string;
  /** Price in lovelace, as a decimal string. */
  amount: string;
  asset: string;
  /** The address to pay (bech32). */
  payTo: string;
  maxTimeoutSeconds?: number;
  extra?: Record<string, unknown>;
}

export interface ResourceInfo {
  url: string;
  description?: string;
  mimeType?: string;
}

export interface PaymentRequired {
  x402Version: number;
  error?: string;
  resource: ResourceInfo;
  accepts: PaymentRequirements[];
}

export interface PaymentPayload {
  x402Version: number;
  resource?: ResourceInfo;
  accepted: PaymentRequirements;
  payload: { transaction: string };
}

export interface PaymentResponse {
  success: boolean;
  transaction?: string;
  network?: string;
  payer?: string;
  errorReason?: string;
}

export function toBase64Json(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function fromBase64Json<T>(b64: string): T {
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))) as T;
}

/** The Cardano offer of a 402 answer for `network`, if it has one. */
export function selectRequirement(required: unknown, network: string): PaymentRequirements | null {
  const accepts = (required as PaymentRequired | null)?.accepts;
  if (!Array.isArray(accepts)) return null;
  return (
    accepts.find(
      (a) =>
        a?.scheme === X402_SCHEME &&
        a.network === network &&
        a.asset === X402_ASSET &&
        typeof a.payTo === "string" &&
        typeof a.amount === "string" &&
        /^[0-9]{1,15}$/.test(a.amount),
    ) ?? null
  );
}
