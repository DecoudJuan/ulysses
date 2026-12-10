const LOVELACE_PER_ADA = 1_000_000n;
const MIN_PAYMENT_LOVELACE = 1_000_000n; // min-UTxO floor for a simple payment

export type AmountValidation =
  | { ok: true; lovelace: bigint }
  | { ok: false; reason: string };

// Parses a decimal ADA string into lovelace as a bigint. Never routes through
// `number`, so there is no floating-point rounding on the way to on-chain
// values.
export function parseAdaToLovelace(input: string): AmountValidation {
  const trimmed = input.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    return { ok: false, reason: "Ingresá un monto positivo, por ejemplo 1.5." };
  }
  const [, whole, frac = ""] = match;
  if (frac.length > 6) {
    return { ok: false, reason: "Como máximo 6 decimales (1 tADA = 1.000.000 lovelace)." };
  }
  const fracPadded = frac.padEnd(6, "0");
  const lovelace = BigInt(whole) * LOVELACE_PER_ADA + BigInt(fracPadded || "0");

  if (lovelace <= 0n) {
    return { ok: false, reason: "El monto tiene que ser mayor que cero." };
  }
  if (lovelace < MIN_PAYMENT_LOVELACE) {
    return { ok: false, reason: "El mínimo por pago es 1 tADA (por el min-UTxO de Cardano)." };
  }
  return { ok: true, lovelace };
}

export interface PaymentAmountContext {
  capRemaining: bigint | null;
  walletLovelace: bigint;
  agentFeeBalance: bigint;
}

export function validatePaymentAmount(
  input: string,
  ctx: PaymentAmountContext,
): AmountValidation {
  const parsed = parseAdaToLovelace(input);
  if (!parsed.ok) return parsed;

  if (ctx.agentFeeBalance <= 0n) {
    return {
      ok: false,
      reason: "La llave del agente no tiene tADA para pagar la comisión. Recargala antes de pagar.",
    };
  }
  if (ctx.capRemaining !== null && parsed.lovelace > ctx.capRemaining) {
    return { ok: false, reason: "Ese pago supera lo que queda del tope de hoy." };
  }
  if (parsed.lovelace > ctx.walletLovelace) {
    return { ok: false, reason: "La wallet no tiene ese saldo." };
  }
  return parsed;
}

const CAP_MENU_ADA = [5n, 10n, 20n, 40n, 80n];

export function validateCapMenuChoice(lovelace: bigint): AmountValidation {
  const ada = lovelace / LOVELACE_PER_ADA;
  const isExact = lovelace % LOVELACE_PER_ADA === 0n && CAP_MENU_ADA.includes(ada);
  if (!isExact) {
    return { ok: false, reason: "El tope sólo puede ser 5, 10, 20, 40 u 80 tADA." };
  }
  return { ok: true, lovelace };
}

export function validateApprovalThreshold(
  threshold: bigint,
  cap: bigint,
): AmountValidation {
  if (threshold <= 0n) {
    return { ok: false, reason: "El umbral de aprobación tiene que ser mayor que cero." };
  }
  if (threshold >= cap) {
    return { ok: false, reason: "El umbral de aprobación tiene que ser menor que el tope." };
  }
  return { ok: true, lovelace: threshold };
}
