import type { UlyssesFailure } from "ulysses-off-chain";

export interface Clause {
  number: number;
  clause: UlyssesFailure;
  title: string;
  description: string;
}

// The judged "momento wow": a rejection lights up the one clause that fired.
// Numbering (§1 tope, §2 comercio, §3 autopago) matches the pitch's own copy;
// §7/§8 cover the two UlyssesFailure reasons the pitch doesn't narrate directly.
export const CLAUSES: Clause[] = [
  {
    number: 1,
    clause: "cap",
    title: "Tope por período",
    description: "El agente no puede gastar más del tope del período actual.",
  },
  {
    number: 2,
    clause: "merchant",
    title: "Comercios permitidos",
    description: "Sólo se puede pagar a direcciones de la lista de comercios.",
  },
  {
    number: 3,
    clause: "self",
    title: "Nunca a sí mismo",
    description: "La llave del agente nunca puede estar en la lista de comercios: la wallet no le puede pagar.",
  },
  {
    number: 4,
    clause: "frozen",
    title: "Congelada",
    description: "Mientras esté congelada, ningún pago sale de la wallet.",
  },
  {
    number: 5,
    clause: "approval",
    title: "Aprobación de pagos grandes",
    description: "Los pagos sobre el umbral esperan que el dueño los apruebe con Lace.",
  },
  {
    number: 6,
    clause: "admin",
    title: "Límites de fábrica",
    description: "Los cambios de reglas no pueden superar lo que permite el contrato de límites.",
  },
  {
    number: 7,
    clause: "fee",
    title: "Comisión del protocolo",
    description: "Todo pago le suma una comisión a Ulysses; sin ella, la red rechaza la transacción.",
  },
  {
    number: 8,
    clause: "paymentCap",
    title: "Tope por pago",
    description: "Ningún pago puede mover más que este monto, aunque quede tope en el período.",
  },
  {
    number: 9,
    clause: "merchantCap",
    title: "Tope por comercio",
    description: "Cada comercio recibe como mucho su propio máximo por período.",
  },
  {
    number: 10,
    clause: "hours",
    title: "Horario permitido",
    description: "Sólo se paga dentro de la franja horaria del día que eligió el dueño.",
  },
  {
    number: 11,
    clause: "payCount",
    title: "Pagos por período",
    description: "El agente hace como mucho esta cantidad de pagos por período.",
  },
  {
    number: 12,
    clause: "expired",
    title: "Vencimiento de la llave del agente",
    description: "Desde la fecha de vencimiento el agente ya no puede pagar, hasta que el dueño la renueve.",
  },
  {
    number: 13,
    clause: "closed",
    title: "Wallet cerrada",
    description: "Una wallet cerrada no puede recibir ni mandar pagos.",
  },
];

/** A UTC payment window as Argentina sees it (UTC-3): "9 a 18 h". */
export function hoursAr(w: { fromHour: number; toHour: number }): string {
  const ar = (h: number) => (h + 21) % 24;
  return `${ar(w.fromHour)} a ${ar(w.toHour)} h`;
}

/**
 * The on-chain validator behind each clause (on-chain/validators/*.ak or the
 * smart-wallet library's own), shown in red mono when it stops a payment.
 * Freeze and close have no validator of their own.
 */
export const VALIDATOR: Partial<Record<UlyssesFailure, string>> = {
  cap: "lovelace_spending_period_limit",
  merchant: "merchant_only",
  self: "ulysses_admin",
  approval: "big_payment_approval",
  admin: "ulysses_admin",
  fee: "protocol_fee",
  paymentCap: "lovelace_spending_limit",
  merchantCap: "merchant_cap",
  hours: "payment_hours",
  payCount: "payment_count",
  expired: "agent_expiry",
};

/** "§2 merchant_only", or "§1" alone when the library checks it. */
export function clauseTag(clause: UlyssesFailure): string {
  const found = CLAUSES.find((c) => c.clause === clause);
  if (!found) return "rechazado";
  const v = VALIDATOR[clause];
  return v ? `§${found.number} ${v}` : `§${found.number}`;
}

/** The clause in a payment tool's error ("Frenada §2: …"), if any. */
export function clauseFromError(text: string): { clause: UlyssesFailure; message: string } | null {
  const m = text.match(/^Frenada §(\d+):\s*([\s\S]*)$/);
  if (!m) return null;
  const found = CLAUSES.find((c) => c.number === Number(m[1]));
  return found ? { clause: found.clause, message: m[2] } : null;
}

export function clauseLabel(clause: UlyssesFailure): string {
  const found = CLAUSES.find((c) => c.clause === clause);
  return found ? `Frenada §${found.number}` : "Rechazada";
}
