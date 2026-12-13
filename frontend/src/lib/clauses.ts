import type { UlyssesFailure } from "ulysses-off-chain";
import type { Lang } from "./lang";
import { safeLang } from "./userMessage";

export interface Clause {
  number: number;
  clause: UlyssesFailure;
  /** In the site language at the time it is read. */
  readonly title: string;
  readonly description: string;
}

// The title and description of each clause, [title, description].
const COPY = {
  es: {
    cap: ["Tope por período", "El agente no puede gastar más del tope del período actual."],
    merchant: ["Comercios permitidos", "Solo se puede pagar a direcciones de la lista de comercios."],
    self: ["Nunca a sí mismo", "La llave del agente nunca puede estar en la lista de comercios: la wallet no le puede pagar."],
    frozen: ["Congelada", "Mientras esté congelada, ningún pago sale de la wallet."],
    approval: ["Aprobación de pagos grandes", "Los pagos sobre el umbral esperan que el dueño los apruebe con Lace."],
    admin: ["Límites de fábrica", "Los cambios de reglas no pueden superar lo que permite el contrato de límites."],
    fee: ["Comisión del protocolo", "Todo pago le suma una comisión a Ulysses; sin ella, la red rechaza la transacción."],
    paymentCap: ["Tope por pago", "Ningún pago puede mover más que este monto, aunque quede tope en el período."],
    merchantCap: ["Tope por comercio", "Cada comercio recibe como mucho su propio máximo por período."],
    hours: ["Horario permitido", "Solo se paga dentro de la franja horaria del día que eligió el dueño."],
    payCount: ["Pagos por período", "El agente hace como mucho esta cantidad de pagos por período."],
    expired: ["Vencimiento de la llave del agente", "Desde la fecha de vencimiento el agente ya no puede pagar, hasta que el dueño la renueve."],
    closed: ["Wallet cerrada", "Una wallet cerrada no puede recibir ni mandar pagos."],
    rejected: ["rechazado", "Rechazada", "Frenada"],
  },
  en: {
    cap: ["Cap per period", "The agent cannot spend more than the cap of the current period."],
    merchant: ["Allowed merchants", "Payments can only go to addresses on the merchant list."],
    self: ["Never to itself", "The agent key can never be on the merchant list: the wallet cannot pay it."],
    frozen: ["Frozen", "While it is frozen, no payment leaves the wallet."],
    approval: ["Approval for large payments", "Payments over the threshold wait for the owner to approve them with Lace."],
    admin: ["Factory limits", "Rule changes cannot go beyond what the limits contract allows."],
    fee: ["Protocol fee", "Every payment adds a fee for Ulysses; without it, the network rejects the transaction."],
    paymentCap: ["Cap per payment", "No payment can move more than this amount, even if cap is left in the period."],
    merchantCap: ["Cap per merchant", "Each merchant receives at most its own maximum per period."],
    hours: ["Allowed hours", "Payments only go out within the time window of the day the owner chose."],
    payCount: ["Payments per period", "The agent makes at most this many payments per period."],
    expired: ["Agent key expiry", "From the expiry date the agent can no longer pay, until the owner renews it."],
    closed: ["Wallet closed", "A closed wallet can neither receive nor send payments."],
    rejected: ["rejected", "Rejected", "Stopped"],
  },
} as const;

type CopyKey = Exclude<keyof (typeof COPY)["es"], "rejected">;

/** Title and description of a clause in the given language. */
export function clauseCopy(clause: UlyssesFailure, lang: Lang = safeLang()): { title: string; description: string } {
  const row = (COPY[lang] as Record<string, readonly string[]>)[clause as CopyKey];
  return row ? { title: row[0], description: row[1] } : { title: clause, description: "" };
}

function make(number: number, clause: UlyssesFailure): Clause {
  return {
    number,
    clause,
    get title() {
      return clauseCopy(clause).title;
    },
    get description() {
      return clauseCopy(clause).description;
    },
  };
}

// The judged "momento wow": a rejection lights up the one clause that fired.
// Numbering (§1 tope, §2 comercio, §3 autopago) matches the pitch's own copy;
// §7/§8 cover the two UlyssesFailure reasons the pitch doesn't narrate directly.
export const CLAUSES: Clause[] = [
  make(1, "cap"),
  make(2, "merchant"),
  make(3, "self"),
  make(4, "frozen"),
  make(5, "approval"),
  make(6, "admin"),
  make(7, "fee"),
  make(8, "paymentCap"),
  make(9, "merchantCap"),
  make(10, "hours"),
  make(11, "payCount"),
  make(12, "expired"),
  make(13, "closed"),
];

/** A UTC payment window as Argentina sees it (UTC-3): "9 a 18 h" / "9 to 18 h". */
export function hoursAr(w: { fromHour: number; toHour: number }, langArg?: Lang | number): string {
  // `.map(hoursAr)` passes the index as the second argument: only a language counts.
  const lang: Lang = langArg === "es" || langArg === "en" ? langArg : safeLang();
  const ar = (h: number) => (h + 21) % 24;
  return `${ar(w.fromHour)} ${lang === "es" ? "a" : "to"} ${ar(w.toHour)} h`;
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
export function clauseTag(clause: UlyssesFailure, lang: Lang = safeLang()): string {
  const found = CLAUSES.find((c) => c.clause === clause);
  if (!found) return COPY[lang].rejected[0];
  const v = VALIDATOR[clause];
  return v ? `§${found.number} ${v}` : `§${found.number}`;
}

/** The clause in a payment tool's error ("Frenada §2: …" or "Stopped §2: …"), if any. */
export function clauseFromError(text: string): { clause: UlyssesFailure; message: string } | null {
  const m = text.match(/^(?:Frenada|Stopped) §(\d+):\s*([\s\S]*)$/);
  if (!m) return null;
  const found = CLAUSES.find((c) => c.number === Number(m[1]));
  return found ? { clause: found.clause, message: m[2] } : null;
}

export function clauseLabel(clause: UlyssesFailure, lang: Lang = safeLang()): string {
  const found = CLAUSES.find((c) => c.clause === clause);
  return found ? `${COPY[lang].rejected[2]} §${found.number}` : COPY[lang].rejected[1];
}
