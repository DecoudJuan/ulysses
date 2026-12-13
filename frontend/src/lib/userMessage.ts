import type { UlyssesFailure } from "ulysses-off-chain";
import { savedLang, type Lang } from "./lang";

/**
 * What the UI says when something fails, in the site language. The off-chain
 * library, the ledger, x402 services and Lace all answer in English: their text
 * goes to the console as the technical detail, never to the screen.
 */

const CLAUSE_DICT = {
  es: {
    cap: "Ese pago supera lo que queda del tope de este período.",
    paymentCap: "Ese pago supera el tope por pago.",
    merchantCap: "Ese comercio ya cobró su tope de este período.",
    merchant: "Ese comercio no está en la lista de comercios permitidos.",
    self: "No se puede pagar a sí misma ni a la llave del agente.",
    frozen: "La wallet está congelada.",
    approval: "Este pago necesita la aprobación del dueño.",
    fee: "Falta la comisión del protocolo.",
    admin: "Los límites de fábrica rechazaron este cambio.",
    closed: "La wallet está cerrada o todavía no se creó.",
    hours: "Fuera del horario permitido: el agente sólo paga dentro de su franja.",
    payCount: "Ya hizo todos los pagos permitidos en este período.",
    expired: "La llave del agente venció: ya no puede pagar.",
    unknown: "La wallet rechazó este pago.",
  },
  en: {
    cap: "That payment is over what is left of this period's cap.",
    paymentCap: "That payment is over the per-payment cap.",
    merchantCap: "That merchant has already been paid its cap for this period.",
    merchant: "That merchant is not on the allowed merchants list.",
    self: "The wallet cannot pay itself or the agent key.",
    frozen: "The wallet is frozen.",
    approval: "This payment needs the owner's approval.",
    fee: "The protocol fee is missing.",
    admin: "The factory limits refused this change.",
    closed: "The wallet is closed or has not been created yet.",
    hours: "Outside the allowed hours: the agent only pays within its time window.",
    payCount: "It has already made all the payments allowed in this period.",
    expired: "The agent key has expired: it can no longer pay.",
    unknown: "The wallet refused this payment.",
  },
} as const;

const MSG_DICT = {
  es: {
    laceDeclined: "Cancelaste la firma en Lace.",
    laceTimeout: "Lace no respondió. Abrí la extensión: puede haber una firma esperando. Si la rechazaste, volvé a intentar.",
    spentInputs: "La wallet cambió mientras se armaba la operación (otra transacción todavía no se confirmó). Esperá unos segundos y probá de nuevo.",
    network: "No pudimos hablar con la red. Revisá la conexión y probá de nuevo.",
    funds: "No alcanzan los tADA para pagar la comisión de la red.",
    agentFunds: "La llave del agente se quedó sin tADA para comisiones. Recargala antes de pagar.",
    networkRefusedChange: "La red rechazó el cambio. Esperá unos segundos y probá de nuevo.",
    capLocked:
      "Los límites de fábrica rechazaron este cambio: el tope por período sólo se cambia cuando el agente no gastó nada en el período.",
    tooManyClauses: "Hay demasiadas cláusulas: cada pago las corre todas. Quitá una antes de agregar otra.",
    noFreeSlot: "No queda un lugar libre en la wallet para este cambio.",
    closeOnlyRecovery: "Sólo se puede cerrar la wallet hacia la dirección de recuperación.",
    requestExpired: "El pedido venció antes de la firma: pedile al agente que lo arme de nuevo.",
    generic: "Algo falló. Probá de nuevo.",
    modelBusy: "El modelo está saturado en este momento. Esperá unos segundos y reintentá.",
    agentDown: "No pudimos hablar con el agente (puede ser un corte de red o del proveedor del modelo). Reintentá.",
  },
  en: {
    laceDeclined: "You cancelled the signature in Lace.",
    laceTimeout: "Lace did not answer. Open the extension: a signature may be waiting. If you rejected it, try again.",
    spentInputs: "The wallet changed while the transaction was being built (another transaction is not confirmed yet). Wait a few seconds and try again.",
    network: "We could not reach the network. Check your connection and try again.",
    funds: "There is not enough tADA to pay the network fee.",
    agentFunds: "The agent key is out of tADA for fees. Top it up before paying.",
    networkRefusedChange: "The network refused the change. Wait a few seconds and try again.",
    capLocked:
      "The factory limits refused this change: the period cap can only change when the agent has spent nothing in the period.",
    tooManyClauses: "There are too many clauses: every payment runs all of them. Remove one before adding another.",
    noFreeSlot: "There is no free slot left in the wallet for this change.",
    closeOnlyRecovery: "The wallet can only be closed to the recovery address.",
    requestExpired: "The request expired before it was signed: ask the agent to build it again.",
    generic: "Something went wrong. Try again.",
    modelBusy: "The model is overloaded right now. Wait a few seconds and retry.",
    agentDown: "We could not reach the agent (a network outage or the model provider may be down). Retry.",
  },
} as const;

type MsgKey = keyof (typeof MSG_DICT)["es"];

/**
 * The site language, or Spanish where there is no browser (the agent's node
 * tests), so no default argument ever throws on a missing `location`.
 */
export function safeLang(): Lang {
  try {
    return savedLang();
  } catch {
    return "es";
  }
}

/** Resolves on every read, so a caller that imports the table follows the site language. */
function live<K extends string>(pick: (lang: Lang) => Record<K, string>): Record<K, string> {
  return new Proxy({} as Record<K, string>, {
    get: (_t, key) => pick(safeLang())[key as K],
    has: (_t, key) => key in pick("es"),
    ownKeys: () => Reflect.ownKeys(pick("es")),
    getOwnPropertyDescriptor: (_t, key) => ({ enumerable: true, configurable: true, value: pick(safeLang())[key as K] }),
  });
}

/**
 * One line per clause: what the person reads when that clause stops a payment.
 * Partial on purpose: a clause added later falls back to the generic line.
 */
export const CLAUSE_TEXT = live<string>((lang) => CLAUSE_DICT[lang]) as Partial<Record<UlyssesFailure, string>> & {
  unknown: string;
  admin: string;
};

export const MSG = live<MsgKey>((lang) => MSG_DICT[lang]) as { readonly [K in MsgKey]: string };

export function clauseText(reason: UlyssesFailure, lang: Lang = safeLang()): string {
  const d: Record<string, string> = CLAUSE_DICT[lang];
  return d[reason] ?? CLAUSE_DICT[lang].unknown;
}

/** An error whose message is already written for the person: shown as is. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

function findUserFacing(err: unknown): UserFacingError | null {
  for (let e: unknown = err, i = 0; e instanceof Error && i < 8; e = (e as { cause?: unknown }).cause, i++) {
    if (e instanceof UserFacingError) return e;
  }
  return null;
}

/** Every message down the `cause` chain, joined: where the ledger's real reason lives. */
export function errorChainText(err: unknown): string {
  const parts: string[] = [];
  let e: unknown = err;
  while (e !== undefined && e !== null && parts.length < 8) {
    if (e instanceof Error) {
      parts.push(e.message);
      e = (e as { cause?: unknown }).cause;
    } else {
      // A CIP-30 wallet (Lace) rejects with a plain { code, info } object.
      if (typeof e === "string") parts.push(e);
      else if (typeof e === "object" && "info" in e) parts.push(String((e as { info: unknown }).info));
      break;
    }
  }
  return parts.join(" | ");
}

function reasonOf(err: unknown): UlyssesFailure | null {
  if (err instanceof Error && err.name === "UlyssesError" && "reason" in err) {
    return (err as { reason: UlyssesFailure }).reason;
  }
  return null;
}

type Cause = "declined" | "expired" | "spent" | "network" | "funds" | "script" | null;

/** What kind of failure the raw text describes, if we recognize it. */
export function classifyRaw(text: string): Cause {
  if (/declin|user ?reject|rejected by (the )?user|user canceled|cancell?ed by user|refused to sign|\bcode"?:? ?2\b/i.test(text)) return "declined";
  if (/OutsideValidity|validity interval|invalid ?hereafter|ttl.*(expired|passed)/i.test(text)) return "expired";
  if (/BadInputs|already (been )?spent|UTxO.*(not found|spent)|missing input|InputsNotFound|unknown (tx )?input/i.test(text)) return "spent";
  if (/insufficient|not enough|UTxO Balance|InsufficientCollateral/i.test(text)) return "funds";
  if (/failed to fetch|networkerror|network error|load failed|timed? ?out|ECONN|ENOTFOUND|\b(429|502|503|504)\b/i.test(text)) return "network";
  if (/script|evaluat|Plutus|Reward\[|validator|redeemer/i.test(text)) return "script";
  return null;
}

export interface UserMessageOptions {
  /** Who pays the network fee: an agent payment says so when the key runs dry. */
  payer?: "agent" | "owner";
  /** Text when nothing more specific is known. */
  fallback?: string;
  /** Defaults to the site language. */
  lang?: Lang;
}

/**
 * The text for any error, in the site language. Clause refusals get their
 * clause's line; library, ledger and Lace errors are matched by kind; the
 * original goes to the console only.
 */
export function userMessage(err: unknown, opts: UserMessageOptions = {}): string {
  const lang = opts.lang ?? safeLang();
  const fallback = opts.fallback ?? MSG_DICT[lang].generic;
  const own = findUserFacing(err);
  if (own) return own.message;
  const reason = reasonOf(err);
  if (reason && reason !== "unknown" && reason !== "admin") return clauseText(reason, lang);
  const raw = errorChainText(err);
  switch (classifyRaw(raw)) {
    case "declined":
      return MSG.laceDeclined;
    case "expired":
      return MSG.requestExpired;
    case "spent":
      return MSG.spentInputs;
    case "funds":
      return opts.payer === "agent" ? MSG.agentFunds : MSG.funds;
    case "network":
      return MSG.network;
    default:
      break;
  }
  if (reason === "unknown") return CLAUSE_TEXT.unknown;
  if (reason === "admin") return adminMessage(err);
  return fallback;
}

/**
 * An owner's change (rules, freeze, close) that the builder refused. The
 * library wraps every such failure as "admin", whatever the real cause:
 * the period-cap explanation only applies when the cap was being changed
 * while locked.
 */
export function adminMessage(err: unknown, p: { capChangeWhileLocked?: boolean } = {}): string {
  const facing = findUserFacing(err);
  if (facing) return facing.message;
  const top = err instanceof Error ? err.message : "";
  if (/At most \d+ clauses/i.test(top)) return MSG.tooManyClauses;
  if (/No free merchant slot/i.test(top)) return MSG.noFreeSlot;
  if (/Closing is only allowed/i.test(top)) return MSG.closeOnlyRecovery;
  const raw = errorChainText(err);
  switch (classifyRaw(raw)) {
    case "declined":
      return MSG.laceDeclined;
    case "expired":
      return MSG.networkRefusedChange;
    case "spent":
      return MSG.spentInputs;
    case "funds":
      return MSG.funds;
    case "network":
      return MSG.network;
    case "script":
      return p.capChangeWhileLocked ? MSG.capLocked : CLAUSE_TEXT.admin;
    default:
      return p.capChangeWhileLocked ? MSG.capLocked : MSG.networkRefusedChange;
  }
}

/** What the chat shows when the request to the model itself failed. */
export function chatErrorMessage(err: unknown, lang: Lang = safeLang()): string {
  const raw = errorChainText(err);
  if (/\b429\b|rate.?limit|too many requests/i.test(raw)) return MSG_DICT[lang].modelBusy;
  return MSG_DICT[lang].agentDown;
}

/** Rejects after `ms` with the Lace-timeout message, so a hidden Lace window never hangs the UI. */
export function withLaceTimeout<T>(p: Promise<T>, ms = 180_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new UserFacingError(MSG.laceTimeout)), ms);
    p.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      },
    );
  });
}
