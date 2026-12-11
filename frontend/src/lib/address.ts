import { bech32 } from "bech32";

// Cardano addresses exceed bech32's default 90-char safety limit.
const BECH32_LIMIT = 1000;

export type AddressValidation =
  | { ok: true; normalized: string }
  | { ok: false; reason: string };

function decode(address: string): { prefix: string } | null {
  try {
    const { prefix } = bech32.decode(address, BECH32_LIMIT);
    return { prefix };
  } catch {
    return null;
  }
}

/**
 * The payment credential (key or script hash, hex) of a Shelley address:
 * the 28 bytes after the header. Null for anything else.
 */
export function paymentCredential(address: string): string | null {
  try {
    const { words } = bech32.decode(address.trim(), BECH32_LIMIT);
    const bytes = bech32.fromWords(words);
    if (bytes.length < 29) return null;
    return bytes
      .slice(1, 29)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

export interface MerchantValidationContext {
  excludedAddresses: string[]; // smart wallet, agent key, recovery address
  existingMerchants: string[];
}

export function validateMerchantAddress(
  input: string,
  ctx: MerchantValidationContext,
): AddressValidation {
  const normalized = input.trim();

  if (normalized.length === 0) {
    return { ok: false, reason: "La dirección no puede estar vacía." };
  }
  if (/\s/.test(normalized)) {
    return { ok: false, reason: "La dirección no puede tener espacios." };
  }

  const decoded = decode(normalized);
  if (!decoded) {
    return {
      ok: false,
      reason: "Esa dirección no es bech32 válido: revisá que la copiaste completa.",
    };
  }

  if (decoded.prefix === "stake" || decoded.prefix === "stake_test") {
    return {
      ok: false,
      reason: "Esa es una dirección de stake, no de pago. Usá la dirección de pago del comercio.",
    };
  }
  if (decoded.prefix === "addr") {
    return {
      ok: false,
      reason: "Esa dirección es de mainnet (addr1…). Ulysses corre en preprod: necesitás una addr_test1…",
    };
  }
  if (decoded.prefix !== "addr_test") {
    return { ok: false, reason: `Prefijo de dirección no reconocido: ${decoded.prefix}.` };
  }

  // Compared by payment credential too: the same key under another stake
  // part is still the agent (or the wallet), and on chain that is what counts.
  const excluded = ctx.excludedAddresses.map((a) => a.trim()).filter(Boolean);
  const credential = paymentCredential(normalized);
  if (
    excluded.includes(normalized) ||
    (credential !== null && excluded.some((a) => paymentCredential(a) === credential))
  ) {
    return {
      ok: false,
      reason: "No podés agregar la wallet, la llave del agente ni la dirección de recuperación como comercio.",
    };
  }

  const existing = ctx.existingMerchants.map((a) => a.trim());
  if (existing.includes(normalized)) {
    return { ok: false, reason: "Ese comercio ya está en la lista." };
  }

  return { ok: true, normalized };
}

export function validateDisplayName(input: string): AddressValidation {
  const normalized = input.trim();
  if (normalized.length < 1 || normalized.length > 40) {
    return { ok: false, reason: "El nombre tiene que tener entre 1 y 40 caracteres." };
  }
  if (/[<>&"']/.test(normalized)) {
    return { ok: false, reason: "El nombre no puede tener caracteres de HTML." };
  }
  return { ok: true, normalized };
}

export function escapeForDisplay(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
