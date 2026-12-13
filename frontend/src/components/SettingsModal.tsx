import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLang, type Lang } from "../lib/lang";
import { sameRules } from "../lib/sameRules";
import type { BrowserWallet } from "@meshsdk/core";
import {
  activeRules,
  sendUpdateRules,
  DEFAULT_BIG_PAYMENT_MENU_ADA,
  DEFAULT_PAYMENT_CAP_MENU_ADA,
  DEFAULT_HOURS_MENU,
  DEFAULT_PAYMENT_COUNT_MENU,
  type HoursWindow,
  readWallet,
  type UlyssesContext,
  type Rule,
  type WalletState,
} from "ulysses-off-chain";
import type { DeploymentRecord } from "../ulysses/deployment";
import {
  withAddedMerchant,
  withApprovalThreshold,
  withCap,
  withExpiry,
  withHours,
  withMerchantCaps,
  withoutMerchant,
  withPaymentCap,
  withPaymentCount,
} from "../ulysses/rules";
import { hoursAr } from "../lib/clauses";
import {
  validateMerchantAddress,
  validateDisplayName,
  escapeForDisplay,
} from "../lib/address";
import { getMerchantMeta, setMerchantMeta } from "../lib/merchantMeta";
import { shortAddress } from "../lib/format";
import { useScrollFade } from "../lib/useScrollFade";
import { CopyButton } from "./panel/CopyButton";
import type { EditSection } from "./ContractCard";
import { CloseWalletControl } from "./CloseWalletControl";
import { ClausesTab, type ClauseToggles } from "./ClausesTab";
import { waitForTxConfirmation } from "../ulysses/waitForTx";
import { hasMerchantList } from "../ulysses/rules";
import { notePendingOwnerTx, settleChain } from "../agent/executeUlyssesTool";
import { setOwnerOp } from "../agent/payGuard";
import {
  adminMessage,
  userMessage,
  UserFacingError,
  withLaceTimeout,
} from "../lib/userMessage";

/** Approval thresholds the factory menu allows (the contract refuses any other). */
function approvalMenu(record: DeploymentRecord): number[] {
  return [
    ...(record.deployment.bigPaymentMenuAda ?? DEFAULT_BIG_PAYMENT_MENU_ADA),
  ].sort((a, b) => a - b);
}

/** Per-payment caps the factory menu allows. */
function paymentCapMenu(record: DeploymentRecord): number[] {
  return [
    ...(record.deployment.paymentCapMenuAda ?? DEFAULT_PAYMENT_CAP_MENU_ADA),
  ].sort((a, b) => a - b);
}

/** Daily payment windows the factory menu allows (UTC hours). */
function hoursMenu(record: DeploymentRecord): HoursWindow[] {
  return record.deployment.hoursMenu ?? DEFAULT_HOURS_MENU;
}

/** Payments per period the factory menu allows. */
function paymentCountMenu(record: DeploymentRecord): number[] {
  return [
    ...(record.deployment.paymentCountMenu ?? DEFAULT_PAYMENT_COUNT_MENU),
  ].sort((a, b) => a - b);
}

const sameWindow = (a: HoursWindow | null, b: HoursWindow | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.fromHour === b.fromHour &&
    a.toHour === b.toHour);

/** Whether `time` is inside a daily UTC window (same arithmetic as the contract). */
function insideWindow(w: HoursWindow, time: number): boolean {
  const day = 86_400_000;
  const opens = w.fromHour * 3_600_000;
  const length = ((((w.toHour - w.fromHour) * 3_600_000) % day) + day) % day;
  const opened = Math.floor((time - opens) / day) * day + opens;
  return time < opened + length;
}

/** `ms` as the value of a datetime-local input, in the browser time zone. */
function toLocalInput(ms: number): string {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

function formatDate(ms: number, lang: Lang): string {
  return new Date(ms).toLocaleString(T[lang].locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

const toAda = (lovelace: bigint) => Number(lovelace / 1_000_000n);

const T = {
  es: {
    locale: "es-AR",
    lastMerchant: "Tiene que quedar al menos un comercio. Para frenar todos los pagos, congelá la wallet.",
    tabs: { clausulas: "Cláusulas", topes: "Topes", comercios: "Comercios", tiempo: "Horario y llave", wallet: "Wallet" },
    rulesReadFail: "No se pudieron leer las reglas activas.",
    unsigned: (n: number) => `Tenés ${n} cambio${n === 1 ? "" : "s"} sin firmar. ¿Salir igual?`,
    docTitle: "Ajustes · Ulysses",
    headingPage: "Ajustes",
    headingModal: "Ajustes del contrato",
    sub: "Cada cambio se firma con tu Lace y queda en la cadena.",
    backPanel: "Volver al panel",
    close: "Cerrar",
    ariaModal: "Ajustes del contrato",
    readingChain: "Leyendo la wallet de la cadena…",
    noCapWord: "sin tope",
    badDate: "§12 La fecha de vencimiento no es válida.",
    tooSoon: "§12 El vencimiento tiene que ser al menos 10 minutos en el futuro. Para frenar al agente ya, congelá la wallet.",
    approvalVsCap: (c: number) => `§5 tiene que ser menor que el tope por período (${c} tADA): bajalo o quitalo en Topes.`,
    payCapVsCap: (c: number) => `§8 no puede pasar el tope por período (${c} tADA): bajalo o quitalo en Topes.`,
    approvalVsPay: (c: number) => `§5 tiene que ser menor que el tope por pago (${c} tADA): si no, ningún pago llega a pedir tu firma.`,
    merchantVsCap: (c: number) => `§9 Ningún comercio puede tener un tope mayor al del período (${c} tADA).`,
    rulesChanged:
      "Las reglas cambiaron mientras editabas (desde otra pestaña o dispositivo). Revisá tus cambios sobre las reglas de ahora y volvé a firmar.",
    chCap: (from: string, to: number) => `§1 Tope: de ${from} a ${to} tADA por período`,
    chApprovalOff: "§5 Quitar la aprobación de pagos grandes",
    chApprovalOn: (n: number) => `§5 Aprobación: pagos de más de ${n} tADA esperan tu firma`,
    chPayCapOff: "§8 Quitar el tope por pago",
    chPayCapOn: (n: number) => `§8 Ningún pago de más de ${n} tADA`,
    chMerchCapOn: (name: string, v: string) => `§9 ${name}: hasta ${v} tADA por período`,
    chMerchCapOff: (name: string) => `§9 ${name}: sin tope propio`,
    chHoursMany: (n: number, list: string) => `§10 Se quitan las ${n} franjas actuales (${list})`,
    chExpiryMany: (n: number) => `§12 Se quitan los ${n} vencimientos actuales`,
    chHoursOn: (w: string) => `§10 Pagos solo de ${w} (hora argentina)`,
    chHoursOff: "§10 Quitar el horario permitido",
    chCountOn: (n: number) => `§11 Hasta ${n} pagos por período`,
    chCountOff: "§11 Quitar el límite de pagos por período",
    chExpiryOn: (d: string) => `§12 La llave del agente vence el ${d}`,
    chExpiryOff: "§12 Quitar el vencimiento de la llave",
    chRemove: (name: string) => `§2 Quitar ${name}`,
    chAdd: (name: string, addr: string) => `§2 Agregar ${name} (${addr})`,
    chAddCap: (c: string) => `, con tope propio de ${c} tADA por período`,
    sectionsAria: "Secciones del contrato",
    h1: "§1 Tope por período (una hora)",
    h1Help: "Lo máximo que el agente puede gastar por período. El techo de fábrica no se puede pasar.",
    capLockedNote: (spent: number, at: string) =>
      `El tope se puede cambiar cuando el agente no gastó nada en el período, para que un tope nuevo no reinicie la cuenta. En este ya gastó ${spent} tADA: se habilita a las ${at}. Si necesitás frenarlo ya, congelá la wallet.`,
    tagCurrent: "actual",
    tagLoosen: "afloja",
    tagTighten: "endurece",
    h8: "§8 Tope por pago",
    h8Help: "Ningún pago solo puede mover más que esto, aunque quede tope en el período.",
    h8Title: (c: number) => `No puede pasar el tope por período (${c} tADA)`,
    none: "Sin",
    noCap: "sin tope",
    h5: "§5 Pagos grandes con tu firma",
    h5Help: "Un pago de más de este monto espera que lo apruebes con Lace.",
    h5Title: (c: number) => `Tiene que ser menor que el tope por período (${c} tADA)`,
    noApproval: "sin aprobación",
    merchantsAria: "Comercios",
    subList: "Lista",
    subCaps: "Tope por comercio",
    h2: "§2 Comercios permitidos",
    merchantDefault: "Comercio",
    copyMerchant: "Copiar la dirección del comercio",
    keep: "Dejar",
    remove: "Quitar",
    newMerchant: "Comercio nuevo",
    capOf: (c: string) => `tope ${c} tADA`,
    capGeneral: "tope general",
    undo: "Deshacer",
    phAddr: "Dirección addr_test1…",
    ariaAddr: "Dirección del comercio",
    phName: "Nombre",
    ariaName: "Nombre del comercio",
    phCap: (c: number) => `Tope ${c}`,
    ariaCap: "Tope propio por período, en tADA",
    titleCap: "Lo máximo que este comercio puede cobrar por período. Vacío: el tope general.",
    add: "Agregar",
    capInvalid: (c: number) => `El tope propio tiene que ser un número entero entre 1 y ${c} tADA (el tope por período). Vacío: rige el general.`,
    capAtPeriod: (v: string, c: number) => `${v} tADA no es menor que el tope por período (${c}): el comercio queda con el tope general, sin tope propio.`,
    capOptional: (c: number) => `Tope propio: opcional, entre 1 y ${c} tADA. Solo cuenta si es menor que el tope por período.`,
    capIgnored: (names: string, c: number) => `${names}: el tope que escribiste no es menor que el tope por período (${c} tADA), así que queda con el tope general.`,
    h9: "§9 Tope por comercio",
    h9Pending: "Los comercios que estás agregando aparecen acá después de firmar; hasta entonces les rige el tope general.",
    h9Help: (c: number) => `Lo máximo que cada comercio puede cobrar por período, en tADA enteros (hasta ${c}, el tope por período). Vacío: sin tope propio, solo el general.`,
    h9Invalid: (c: number) => `Cada tope tiene que ser un número entero entre 1 y ${c} (el tope por período).`,
    h10: "§10 Horario permitido",
    h10Help: "El agente solo paga dentro de esta franja, todos los días (hora argentina). Un pago grande que apruebes también tiene que entrar en el horario.",
    hoursTitle: (a: number, b: number) => `${a} a ${b} h UTC`,
    noHours: "sin horario",
    tagAR: "hora AR",
    outsideWindow: "Ahora está fuera de esa franja: el agente no va a poder pagar hasta que abra.",
    h11: "§11 Pagos por período",
    h11Help: "Como mucho esta cantidad de pagos por período, aunque quede tope. Cambiar el número empieza la cuenta de nuevo.",
    h11Count: (n: number) => ` En este período lleva ${n}.`,
    noLimit: "sin límite",
    payments: "pagos",
    h12: "§12 Vencimiento de la llave del agente",
    h12Help: "Desde esta fecha el agente ya no puede pagar. Para renovarlo, poné una fecha nueva y firmá. Vacío: la llave no vence.",
    expired: (d: string) => `La llave venció el ${d}: el agente no puede pagar hasta que la renueves.`,
    ariaExpiry: "Fecha de vencimiento de la llave del agente",
    noExpiry: "Sin vencimiento",
    hClose: "Cerrar la wallet",
    hCloseHelp: "Manda todo el saldo a la dirección de recuperación que se fijó al crear la wallet. No se puede deshacer.",
    closeNeedsLace: "Conectá Lace como dueño para poder cerrarla.",
    unsignedFoot: (n: number) => `${n} cambio${n === 1 ? "" : "s"} sin firmar`,
    noChanges: "Sin cambios",
    review: "Revisar y firmar",
    sentTitle: "Enviado, esperando la red",
    sentNote: (tx: string) =>
      `El cambio ya está firmado y enviado (tx ${tx}…), pero la red todavía no lo confirmó. Puede tardar unos minutos: no hace falta firmarlo de nuevo. Cuando se confirme, lo vas a ver en la pestaña Contrato del panel.`,
    backContract: "Volver al contrato",
    reviewTitle: "Revisá antes de firmar",
    needLace: "Conectá Lace como dueño para poder firmar este cambio.",
    laceWindow: "Lace abrió una ventana para firmar. Si no la ves, tocá el ícono de Lace en la barra del navegador.",
    back: "Volver",
    phases: { build: "Armando el cambio…", sign: "Firmá en Lace…", submit: "Enviando…", confirm: "Esperando la red…" },
    signLace: "Firmar con Lace",
  },
  en: {
    locale: "en-US",
    lastMerchant: "At least one merchant has to stay. To stop all payments, freeze the wallet.",
    tabs: { clausulas: "Clauses", topes: "Caps", comercios: "Merchants", tiempo: "Hours and key", wallet: "Wallet" },
    rulesReadFail: "Could not read the active rules.",
    unsigned: (n: number) => `You have ${n} unsigned change${n === 1 ? "" : "s"}. Leave anyway?`,
    docTitle: "Settings · Ulysses",
    headingPage: "Settings",
    headingModal: "Contract settings",
    sub: "Every change is signed with your Lace and goes on the chain.",
    backPanel: "Back to the panel",
    close: "Close",
    ariaModal: "Contract settings",
    readingChain: "Reading the wallet from the chain…",
    noCapWord: "no cap",
    badDate: "§12 The expiry date is not valid.",
    tooSoon: "§12 The expiry has to be at least 10 minutes in the future. To stop the agent now, freeze the wallet.",
    approvalVsCap: (c: number) => `§5 has to be lower than the cap per period (${c} tADA): lower it or remove it in Caps.`,
    payCapVsCap: (c: number) => `§8 cannot exceed the cap per period (${c} tADA): lower it or remove it in Caps.`,
    approvalVsPay: (c: number) => `§5 has to be lower than the cap per payment (${c} tADA): otherwise no payment ever asks for your signature.`,
    merchantVsCap: (c: number) => `§9 No merchant can have a cap above the period cap (${c} tADA).`,
    rulesChanged:
      "The rules changed while you were editing (from another tab or device). Check your changes against the current rules and sign again.",
    chCap: (from: string, to: number) => `§1 Cap: from ${from} to ${to} tADA per period`,
    chApprovalOff: "§5 Remove approval for large payments",
    chApprovalOn: (n: number) => `§5 Approval: payments over ${n} tADA wait for your signature`,
    chPayCapOff: "§8 Remove the cap per payment",
    chPayCapOn: (n: number) => `§8 No payment over ${n} tADA`,
    chMerchCapOn: (name: string, v: string) => `§9 ${name}: up to ${v} tADA per period`,
    chMerchCapOff: (name: string) => `§9 ${name}: no cap of its own`,
    chHoursMany: (n: number, list: string) => `§10 The ${n} current windows are removed (${list})`,
    chExpiryMany: (n: number) => `§12 The ${n} current expiries are removed`,
    chHoursOn: (w: string) => `§10 Payments only ${w} (Argentina time)`,
    chHoursOff: "§10 Remove the allowed hours",
    chCountOn: (n: number) => `§11 Up to ${n} payments per period`,
    chCountOff: "§11 Remove the limit on payments per period",
    chExpiryOn: (d: string) => `§12 The agent key expires on ${d}`,
    chExpiryOff: "§12 Remove the key expiry",
    chRemove: (name: string) => `§2 Remove ${name}`,
    chAdd: (name: string, addr: string) => `§2 Add ${name} (${addr})`,
    chAddCap: (c: string) => `, with its own cap of ${c} tADA per period`,
    sectionsAria: "Contract sections",
    h1: "§1 Cap per period (one hour)",
    h1Help: "The most the agent can spend per period. The factory ceiling cannot be exceeded.",
    capLockedNote: (spent: number, at: string) =>
      `The cap can be changed when the agent has spent nothing in the period, so a new cap does not restart the count. In this one it has already spent ${spent} tADA: it opens at ${at}. If you need to stop it now, freeze the wallet.`,
    tagCurrent: "current",
    tagLoosen: "looser",
    tagTighten: "tighter",
    h8: "§8 Cap per payment",
    h8Help: "No single payment can move more than this, even if there is cap left in the period.",
    h8Title: (c: number) => `Cannot exceed the cap per period (${c} tADA)`,
    none: "None",
    noCap: "no cap",
    h5: "§5 Large payments with your signature",
    h5Help: "A payment over this amount waits for you to approve it with Lace.",
    h5Title: (c: number) => `Has to be lower than the cap per period (${c} tADA)`,
    noApproval: "no approval",
    merchantsAria: "Merchants",
    subList: "List",
    subCaps: "Cap per merchant",
    h2: "§2 Allowed merchants",
    merchantDefault: "Merchant",
    copyMerchant: "Copy the merchant address",
    keep: "Keep",
    remove: "Remove",
    newMerchant: "New merchant",
    capOf: (c: string) => `cap ${c} tADA`,
    capGeneral: "general cap",
    undo: "Undo",
    phAddr: "Address addr_test1…",
    ariaAddr: "Merchant address",
    phName: "Name",
    ariaName: "Merchant name",
    phCap: (c: number) => `Cap ${c}`,
    ariaCap: "Own cap per period, in tADA",
    titleCap: "The most this merchant can charge per period. Empty: the general cap.",
    add: "Add",
    capInvalid: (c: number) => `The own cap has to be a whole number between 1 and ${c} tADA (the cap per period). Empty: the general cap applies.`,
    capAtPeriod: (v: string, c: number) => `${v} tADA is not lower than the cap per period (${c}): the merchant keeps the general cap, with no cap of its own.`,
    capOptional: (c: number) => `Own cap: optional, between 1 and ${c} tADA. It only counts if it is lower than the cap per period.`,
    capIgnored: (names: string, c: number) => `${names}: the cap you typed is not lower than the cap per period (${c} tADA), so it keeps the general cap.`,
    h9: "§9 Cap per merchant",
    h9Pending: "The merchants you are adding show up here after you sign; until then the general cap applies to them.",
    h9Help: (c: number) => `The most each merchant can charge per period, in whole tADA (up to ${c}, the cap per period). Empty: no cap of its own, only the general one.`,
    h9Invalid: (c: number) => `Each cap has to be a whole number between 1 and ${c} (the cap per period).`,
    h10: "§10 Allowed hours",
    h10Help: "The agent only pays inside this window, every day (Argentina time). A large payment you approve also has to fall inside the hours.",
    hoursTitle: (a: number, b: number) => `${a} to ${b} h UTC`,
    noHours: "no hours",
    tagAR: "AR time",
    outsideWindow: "It is outside that window right now: the agent will not be able to pay until it opens.",
    h11: "§11 Payments per period",
    h11Help: "At most this many payments per period, even if there is cap left. Changing the number restarts the count.",
    h11Count: (n: number) => ` This period it is at ${n}.`,
    noLimit: "no limit",
    payments: "payments",
    h12: "§12 Agent key expiry",
    h12Help: "From this date the agent can no longer pay. To renew it, set a new date and sign. Empty: the key does not expire.",
    expired: (d: string) => `The key expired on ${d}: the agent cannot pay until you renew it.`,
    ariaExpiry: "Agent key expiry date",
    noExpiry: "No expiry",
    hClose: "Close the wallet",
    hCloseHelp: "Sends the whole balance to the recovery address set when the wallet was created. This cannot be undone.",
    closeNeedsLace: "Connect Lace as the owner to be able to close it.",
    unsignedFoot: (n: number) => `${n} unsigned change${n === 1 ? "" : "s"}`,
    noChanges: "No changes",
    review: "Review and sign",
    sentTitle: "Sent, waiting for the network",
    sentNote: (tx: string) =>
      `The change is already signed and sent (tx ${tx}…), but the network has not confirmed it yet. It can take a few minutes: there is no need to sign it again. Once it confirms, you will see it in the Contract tab of the panel.`,
    backContract: "Back to the contract",
    reviewTitle: "Review before signing",
    needLace: "Connect Lace as the owner to be able to sign this change.",
    laceWindow: "Lace opened a window to sign. If you do not see it, click the Lace icon in the browser bar.",
    back: "Back",
    phases: { build: "Building the change…", sign: "Sign in Lace…", submit: "Sending…", confirm: "Waiting for the network…" },
    signLace: "Sign with Lace",
  },
} as const;

type SettingsTab =
  "clausulas" | "topes" | "comercios" | "porComercio" | "tiempo" | "wallet";
const TAB_OF: Record<EditSection, SettingsTab> = {
  clauses: "clausulas",
  cap: "topes",
  paymentCap: "topes",
  approval: "topes",
  merchants: "comercios",
  merchantCaps: "comercios",
  hours: "tiempo",
  payCount: "tiempo",
  expiry: "tiempo",
};
const TABS: { id: Exclude<SettingsTab, "porComercio"> }[] = [
  { id: "clausulas" },
  { id: "topes" },
  { id: "comercios" },
  { id: "tiempo" },
  { id: "wallet" },
];

export function SettingsModal({
  ulyssesCtx,
  record,
  wallet,
  ownerKeyHash,
  laceWallet,
  focus,
  onWalletChange,
  onCloseWallet,
  onClose,
  agentAddress = null,
  variant = "modal",
  pendingRef,
  walletError = null,
}: {
  ulyssesCtx: UlyssesContext;
  record: DeploymentRecord;
  wallet: WalletState | null;
  ownerKeyHash: string | null;
  laceWallet: BrowserWallet | null;
  focus: EditSection;
  onWalletChange: (wallet: WalletState) => void;
  onCloseWallet: () => void | Promise<void>;
  onClose: () => void;
  agentAddress?: string | null;
  /** "page": a full page in place of the cards, tabs down the side. */
  variant?: "modal" | "page";
  /** How many changes are drafted and unsigned: the page asks before the back button drops them. */
  pendingRef?: { current: number };
  /** The wallet could not be read: said here, with the way back still on screen. */
  walletError?: string | null;
}) {
  const { lang } = useLang();
  const t = T[lang];
  const [currentRules, setCurrentRules] = useState<Rule[] | null>(null);
  const [pendingCapAda, setPendingCapAda] = useState<number | null>(null);
  // undefined = unchanged; null = drop the clause; a number = new threshold.
  const [pendingApproval, setPendingApproval] = useState<
    number | null | undefined
  >(undefined);
  const [pendingPaymentCap, setPendingPaymentCap] = useState<
    number | null | undefined
  >(undefined);
  // null = unchanged; otherwise whole tADA per merchant address, "" = no cap.
  const [pendingMerchantCaps, setPendingMerchantCaps] = useState<Record<
    string,
    string
  > | null>(null);
  // undefined = unchanged; null = drop the clause; otherwise the new value.
  const [pendingHours, setPendingHours] = useState<
    HoursWindow | null | undefined
  >(undefined);
  const [pendingPayCount, setPendingPayCount] = useState<
    number | null | undefined
  >(undefined);
  // The expiry as typed in the date input (local time); "" = no expiry.
  const [expiryDraft, setExpiryDraft] = useState<string | null>(null);
  // When the modal opened: the checks against the clock use it.
  // Read on every render: the page can stay open a long time (§10, §12 checks).
  const now = Date.now();
  const [pendingMerchants, setPendingMerchants] = useState<
    { address: string; name: string; cap: string }[]
  >([]);
  const [removedMerchants, setRemovedMerchants] = useState<string[]>([]);
  const [addrDraft, setAddrDraft] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  // The new merchant's own cap per period, in whole tADA; empty = the period cap.
  const [capDraft, setCapDraft] = useState("");
  const [addrError, setAddrError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [phase, setPhase] = useState<"build" | "sign" | "submit" | "confirm">(
    "build",
  );
  const [signError, setSignError] = useState<string | null>(null);
  // Sent but not confirmed in time: the review ends there, without a sign button.
  const [sentTx, setSentTx] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Dev only (?shot=…aj-topes): a tab open for the captures.
  const shotTab = import.meta.env.DEV
    ? (new URLSearchParams(location.search).get("shot") ?? "").match(/aj-(clausulas|topes|comercios|tiempo|wallet)/)?.[1] as SettingsTab | undefined
    : undefined;
  const [tab, setTabRaw] = useState<SettingsTab>(shotTab ?? TAB_OF[focus]);
  const paneFade = useScrollFade<HTMLDivElement>();
  const [slide, setSlide] = useState<"left" | "right" | "none">("none");
  // Inside Comercios: the list, or each merchant's own cap.
  const [merchantSub, setMerchantSub] = useState<"lista" | "topes">(
    focus === "merchantCaps" ? "topes" : "lista",
  );
  const setTab = (requested: SettingsTab) => {
    const next: SettingsTab =
      requested === "porComercio" ? "comercios" : requested;
    if (requested === "porComercio") setMerchantSub("topes");
    else if (requested === "comercios") setMerchantSub("lista");
    const from = TABS.findIndex((t) => t.id === tab);
    const to = TABS.findIndex((t) => t.id === next);
    setSlide(to > from ? "left" : to < from ? "right" : "none");
    setTabRaw(next);
  };

  useEffect(() => {
    activeRules(ulyssesCtx)
      .then(setCurrentRules)
      .catch((err) =>
        setLoadError(
          userMessage(err, {
            fallback: t.rulesReadFail,
          }),
        ),
      );

  }, [ulyssesCtx]);

  useEffect(() => setTabRaw(shotTab ?? TAB_OF[focus]), [focus, shotTab]);

  const asPage = variant === "page";
  // Unsigned changes, counted on each render below: leaving asks first.
  const pendingCount = useRef(0);
  const setPendingCount = (n: number) => {
    pendingCount.current = n;
    if (pendingRef) pendingRef.current = n;
  };
  const requestClose = () => {
    const n = pendingCount.current;
    if (
      n > 0 &&
      !window.confirm(t.unsigned(n))
    )
      return;
    setPendingCount(0);
    onClose();
  };
  // Leaving after a signature (or with nothing pending): no question.
  const closeNow = () => {
    setPendingCount(0);
    onClose();
  };

  // As a page, Escape does not leave: it would drop the drafted changes (and
  // it also closes the date picker of §12).
  useEffect(() => {
    if (asPage) return;
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && !signing && requestClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  useEffect(
    () => () => {
      if (pendingRef) pendingRef.current = 0;
    },
    [pendingRef],
  );

  // A new screen: the heading takes focus and the tab says where you are.
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!asPage) return;
    headingRef.current?.focus();
    const previous = document.title;
    document.title = t.docTitle;
    return () => {
      document.title = previous;
    };
  }, [asPage, t.docTitle]);

  const header = (
    <header className="modal-header">
      <div>
        <h2 ref={headingRef} tabIndex={-1}>
          {asPage ? t.headingPage : t.headingModal}
        </h2>
        {!asPage && (
          <span className="modal-sub">
            {t.sub}
          </span>
        )}
      </div>
      <button className="btn btn-small" onClick={requestClose} disabled={signing}>
        {asPage ? t.backPanel : t.close}
      </button>
    </header>
  );
  const frame = (body: ReactNode) => (
    <div
      className={asPage ? "settings-page" : "modal-backdrop"}
      onMouseDown={(e) =>
        !asPage && e.target === e.currentTarget && !signing && requestClose()
      }
    >
      <div
        className={`modal settings-modal glass in${asPage ? " settings-as-page" : ""}`}
        role={asPage ? "region" : "dialog"}
        aria-modal={asPage ? undefined : true}
        aria-label={t.ariaModal}
      >
        {header}
        {body}
      </div>
    </div>
  );

  if (!wallet) {
    setPendingCount(0);
    return frame(
      <>
        {loadError && <p className="notice notice-error">{loadError}</p>}
        {walletError ? (
          <div className="modal-body">
            <p className="notice notice-error">{walletError}</p>
          </div>
        ) : (
          <div className="modal-body" aria-busy="true">
            <p className="setting-help" role="status">
              {t.readingChain}
            </p>
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        )}
      </>,
    );
  }

  const currentCapAda = wallet.cap
    ? Number(wallet.cap.lovelace / 1_000_000n)
    : null;
  const currentApproval =
    wallet.bigPaymentThreshold !== null
      ? Number(wallet.bigPaymentThreshold / 1_000_000n)
      : null;
  const currentPaymentCap =
    wallet.paymentCap !== null ? toAda(wallet.paymentCap) : null;
  const currentMerchantCaps: Record<string, string> = Object.fromEntries(
    wallet.merchants.map((m) => {
      const c = wallet.merchantCaps.find((x) => x.merchant === m);
      return [m, c ? String(toAda(c.lovelace)) : ""];
    }),
  );
  const ceilingAda = Math.max(...record.deployment.capMenuAda);
  // The values the wallet will have once signed: everything else is checked against these.
  const effCap = pendingCapAda ?? currentCapAda ?? ceilingAda;
  // The factory refuses to swap the period cap once it has spent something this
  // period (otherwise a new cap would restart the count): it opens again when
  // the period renews.
  const capLocked = !!wallet.cap && wallet.cap.spentThisPeriod > 0n;
  const capOpensAt = wallet.cap
    ? new Date(wallet.cap.periodEnd).toLocaleTimeString(t.locale, {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
    : "";
  const effApproval =
    pendingApproval !== undefined ? pendingApproval : currentApproval;
  const effPaymentCap =
    pendingPaymentCap !== undefined ? pendingPaymentCap : currentPaymentCap;
  const merchantCapsDraft = pendingMerchantCaps ?? currentMerchantCaps;
  const merchantCapsInvalid = Object.values(merchantCapsDraft).some(
    (v) =>
      v !== "" &&
      !(Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= effCap),
  );
  // The new merchant's own cap: whole tADA up to the period cap; equal to it means no cap of its own.
  const newCapTyped = capDraft.trim();
  const newCapInvalid =
    newCapTyped !== "" &&
    !(
      Number.isInteger(Number(newCapTyped)) &&
      Number(newCapTyped) >= 1 &&
      Number(newCapTyped) <= effCap
    );
  const newCapAtPeriod =
    newCapTyped !== "" && !newCapInvalid && Number(newCapTyped) >= effCap;
  const merchantCapsChanged =
    pendingMerchantCaps !== null &&
    wallet.merchants.some(
      (m) => (pendingMerchantCaps[m] ?? "") !== currentMerchantCaps[m],
    );
  const currentHours: HoursWindow | null = wallet.hours[0] ?? null;
  const currentPayCount = wallet.payCount?.max ?? null;
  const currentExpiry = wallet.expiresAt;
  const effHours = pendingHours !== undefined ? pendingHours : currentHours;
  const effPayCount =
    pendingPayCount !== undefined ? pendingPayCount : currentPayCount;
  const expiryText =
    expiryDraft ?? (currentExpiry !== null ? toLocalInput(currentExpiry) : "");
  const draftExpiry = expiryText === "" ? null : new Date(expiryText).getTime();
  const expiryChanged = expiryDraft !== null && draftExpiry !== currentExpiry;
  const conflicts: string[] = [];
  if (expiryChanged && draftExpiry !== null && Number.isNaN(draftExpiry))
    conflicts.push(t.badDate);
  else if (
    expiryChanged &&
    draftExpiry !== null &&
    draftExpiry <= now + 600_000
  )
    conflicts.push(t.tooSoon);
  if (effApproval !== null && effApproval >= effCap)
    conflicts.push(t.approvalVsCap(effCap));
  if (effPaymentCap !== null && effPaymentCap > effCap)
    conflicts.push(t.payCapVsCap(effCap));
  if (
    effApproval !== null &&
    effPaymentCap !== null &&
    effApproval >= effPaymentCap
  )
    conflicts.push(t.approvalVsPay(effPaymentCap));
  if (
    Object.values(merchantCapsDraft).some((v) => v !== "" && Number(v) > effCap)
  )
    conflicts.push(t.merchantVsCap(effCap));
  const hoursChanged =
    pendingHours !== undefined && !sameWindow(pendingHours, currentHours);
  const payCountChanged =
    pendingPayCount !== undefined && pendingPayCount !== currentPayCount;
  const hasPending =
    hoursChanged ||
    payCountChanged ||
    expiryChanged ||
    pendingCapAda !== null ||
    pendingApproval !== undefined ||
    pendingPaymentCap !== undefined ||
    merchantCapsChanged ||
    pendingMerchants.length > 0 ||
    removedMerchants.length > 0;

  const anyCap = (caps: Record<string, string>) =>
    Object.values(caps).some((v) => v !== "");
  const currentToggles: ClauseToggles = {
    approval: currentApproval !== null ? "on" : "off",
    paymentCap: currentPaymentCap !== null ? "on" : "off",
    merchantCaps: anyCap(currentMerchantCaps) ? "on" : "off",
    hours: currentHours !== null ? "on" : "off",
    payCount: currentPayCount !== null ? "on" : "off",
    expiry: currentExpiry !== null ? "on" : "off",
  };
  const draftToggles: ClauseToggles = {
    approval:
      pendingApproval === undefined
        ? currentToggles.approval
        : pendingApproval === null
          ? "off"
          : "on",
    paymentCap:
      pendingPaymentCap === undefined
        ? currentToggles.paymentCap
        : pendingPaymentCap === null
          ? "off"
          : "on",
    // A new merchant with its own cap turns §9 on when signed.
    merchantCaps:
      anyCap(merchantCapsDraft) ||
      pendingMerchants.some((m) => m.cap && Number(m.cap) < effCap)
        ? "on"
        : "off",
    hours: effHours !== null ? "on" : "off",
    payCount: effPayCount !== null ? "on" : "off",
    expiry: expiryText !== "" ? "on" : "off",
  };
  // Wallets deployed before §10 to §12 do not have them in their factory menus.
  const newClausesDeployed = "hoursMenu" in record.scripts;
  const pick = (menu: number[], preferred: number) =>
    menu.includes(preferred) ? preferred : menu[0]!;

  function toggleClause(k: keyof ClauseToggles, next: "on" | "off") {
    if (k === "approval") {
      if (next === currentToggles.approval) setPendingApproval(undefined);
      else
        setPendingApproval(
          next === "off" ? null : pick(approvalMenu(record), 10),
        );
    } else if (k === "paymentCap") {
      if (next === currentToggles.paymentCap) setPendingPaymentCap(undefined);
      else
        setPendingPaymentCap(
          next === "off" ? null : pick(paymentCapMenu(record), 20),
        );
    } else if (k === "hours") {
      if (next === currentToggles.hours) setPendingHours(undefined);
      else setPendingHours(next === "off" ? null : hoursMenu(record)[0]!);
    } else if (k === "payCount") {
      if (next === currentToggles.payCount) setPendingPayCount(undefined);
      else
        setPendingPayCount(
          next === "off" ? null : pick(paymentCountMenu(record), 10),
        );
    } else if (k === "expiry") {
      if (next === currentToggles.expiry) setExpiryDraft(null);
      else
        setExpiryDraft(
          next === "off" ? "" : toLocalInput(Date.now() + 30 * 86_400_000),
        );
    } else {
      if (next === currentToggles.merchantCaps) setPendingMerchantCaps(null);
      else
        setPendingMerchantCaps(
          Object.fromEntries(
            wallet!.merchants.map((m) => [
              m,
              next === "off" ? "" : String(Math.min(10, ceilingAda)),
            ]),
          ),
        );
    }
  }

  function addMerchant() {
    const result = validateMerchantAddress(addrDraft, {
      excludedAddresses: [
        record.scripts.walletAddress as string,
        record.roles.recoveryAddress ?? "",
        agentAddress ?? "",
      ],
      existingMerchants: [
        ...(wallet?.merchants ?? []),
        ...pendingMerchants.map((m) => m.address),
      ],
    });
    if (!result.ok) {
      setAddrError(result.reason);
      return;
    }
    const nameResult = validateDisplayName(nameDraft || addrDraft);
    if (!nameResult.ok) {
      setAddrError(nameResult.reason);
      return;
    }
    setPendingMerchants((prev) => [
      ...prev,
      {
        address: result.normalized,
        name: nameResult.normalized,
        cap: capDraft.trim(),
      },
    ]);
    setAddrDraft("");
    setNameDraft("");
    setCapDraft("");
    setAddrError(null);
  }

  function toggleRemove(address: string) {
    // An empty list is the freeze rule: the last merchant has to stay.
    const removing = !removedMerchants.includes(address);
    const left =
      wallet!.merchants.filter(
        (m) => m !== address && !removedMerchants.includes(m),
      ).length + pendingMerchants.length;
    if (removing && left === 0) {
      setAddrError(t.lastMerchant);
      return;
    }
    setAddrError(null);
    setRemovedMerchants((prev) =>
      prev.includes(address)
        ? prev.filter((a) => a !== address)
        : [...prev, address],
    );
  }

  async function confirmAndSign() {
    if (!laceWallet || !ownerKeyHash || !currentRules) return;
    setSigning(true);
    setOwnerOp({ es: "cambiando las reglas de", en: "changing the rules of" });
    setSignError(null);
    try {
      // Ajustes may have been open a while: re-read the rules on chain right
      // before building, once a payment still in flight has settled.
      setPhase("build");
      await settleChain({ ulyssesCtx });
      const fresh = await activeRules(ulyssesCtx);
      if (!sameRules(fresh, currentRules)) {
        setCurrentRules(fresh);
        onWalletChange(await readWallet(ulyssesCtx, fresh));
        setReviewing(false);
        throw new UserFacingError(t.rulesChanged);
      }
      const removed = (m: string) => removedMerchants.includes(m);
      let to = currentRules;
      if (pendingCapAda !== null) to = withCap(to, pendingCapAda);
      if (pendingApproval !== undefined)
        to = withApprovalThreshold(to, pendingApproval);
      if (pendingPaymentCap !== undefined)
        to = withPaymentCap(to, pendingPaymentCap);
      // A new merchant with its own cap below the period cap: it joins §9
      // (with the existing merchants' caps as drafted).
      const newCaps = pendingMerchants.flatMap((m) =>
        m.cap && Number(m.cap) < effCap
          ? [{ merchant: m.address, ada: Number(m.cap) }]
          : [],
      );
      if (newCaps.length) {
        const draft = pendingMerchantCaps ?? currentMerchantCaps;
        to = withMerchantCaps(to, [
          ...wallet!.merchants.flatMap((m) =>
            draft[m] && !removed(m)
              ? [{ merchant: m, ada: Number(draft[m]) }]
              : [],
          ),
          ...newCaps,
        ]);
      } else if (merchantCapsChanged && pendingMerchantCaps)
        to = withMerchantCaps(
          to,
          wallet!.merchants.flatMap((m) =>
            pendingMerchantCaps[m] && !removed(m)
              ? [{ merchant: m, ada: Number(pendingMerchantCaps[m]) }]
              : [],
          ),
        );
      if (hoursChanged) to = withHours(to, pendingHours ?? null);
      if (payCountChanged) to = withPaymentCount(to, pendingPayCount ?? null);
      if (expiryChanged) to = withExpiry(to, draftExpiry);
      for (const m of removedMerchants) to = withoutMerchant(to, m);
      for (const m of pendingMerchants) to = withAddedMerchant(to, m.address);
      if (!hasMerchantList(to)) throw new UserFacingError(t.lastMerchant);

      // Retries once with a re-registration if a rule credential was registered beforehand.
      let txHash = "";
      await sendUpdateRules(
        ulyssesCtx,
        { owner: laceWallet, ownerKeyHash, from: currentRules, to },
        async (built) => {
          setPhase("sign");
          // Lace sometimes opens its window behind the browser, or not at all
          // until the extension is clicked: give up after a while instead of
          // spinning forever.
          await withLaceTimeout(built.sign());
          setPhase("submit");
          await built.submit();
          txHash = built.txHash;
        },
      );
      if (txHash) {
        setPhase("confirm");
        const confirmed = await waitForTxConfirmation(
          ulyssesCtx.provider,
          txHash,
          120_000,
        );
        if (!confirmed) {
          notePendingOwnerTx(txHash);
          for (const m of pendingMerchants)
            setMerchantMeta(m.address, { name: m.name, category: "otro" });
          setSentTx(txHash);
          return;
        }
      }

      for (const m of pendingMerchants)
        setMerchantMeta(m.address, { name: m.name, category: "otro" });
      onWalletChange(await readWallet(ulyssesCtx, to));
      closeNow();
    } catch (err) {
      console.error(err);
      // The library labels any builder failure "admin": the cap text only
      // when the cap was really being changed while locked.
      setSignError(
        adminMessage(err, {
          capChangeWhileLocked: pendingCapAda !== null && capLocked,
        }),
      );
    } finally {
      setSigning(false);
      setOwnerOp(null);
    }
  }

  const changes: string[] = [];
  if (pendingCapAda !== null)
    changes.push(t.chCap(String(currentCapAda ?? t.noCapWord), pendingCapAda));
  if (pendingApproval !== undefined)
    changes.push(
      pendingApproval === null
        ? t.chApprovalOff
        : t.chApprovalOn(pendingApproval),
    );
  if (pendingPaymentCap !== undefined)
    changes.push(
      pendingPaymentCap === null
        ? t.chPayCapOff
        : t.chPayCapOn(pendingPaymentCap),
    );
  if (merchantCapsChanged && pendingMerchantCaps)
    for (const m of wallet.merchants)
      if ((pendingMerchantCaps[m] ?? "") !== currentMerchantCaps[m])
        changes.push(
          pendingMerchantCaps[m]
            ? t.chMerchCapOn(getMerchantMeta(m)?.name ?? shortAddress(m), pendingMerchantCaps[m]!)
            : t.chMerchCapOff(getMerchantMeta(m)?.name ?? shortAddress(m)),
        );
  // A wallet set up from the CLI or MCP may carry several windows or expiries:
  // an edit here replaces all of them, so say so before signing.
  if (hoursChanged && wallet.hours.length > 1)
    changes.push(
      t.chHoursMany(wallet.hours.length, wallet.hours.map((h) => hoursAr(h, lang)).join(", ")),
    );
  const expiryCount = wallet.rules.filter(
    (r) => r.rule?.kind === "expiry",
  ).length;
  if (expiryChanged && expiryCount > 1)
    changes.push(t.chExpiryMany(expiryCount));
  if (hoursChanged)
    changes.push(
      pendingHours
        ? t.chHoursOn(hoursAr(pendingHours, lang))
        : t.chHoursOff,
    );
  if (payCountChanged)
    changes.push(
      pendingPayCount !== null && pendingPayCount !== undefined
        ? t.chCountOn(pendingPayCount)
        : t.chCountOff,
    );
  if (expiryChanged)
    changes.push(
      draftExpiry !== null && !Number.isNaN(draftExpiry)
        ? t.chExpiryOn(formatDate(draftExpiry, lang))
        : t.chExpiryOff,
    );
  for (const m of removedMerchants)
    changes.push(t.chRemove(getMerchantMeta(m)?.name ?? shortAddress(m)));
  for (const m of pendingMerchants)
    changes.push(
      t.chAdd(escapeForDisplay(m.name), shortAddress(m.address)) +
        (m.cap && Number(m.cap) < effCap ? t.chAddCap(m.cap) : ""),
    );

  setPendingCount(hasPending && !sentTx ? changes.length : 0);
  return frame(
      <>
        {loadError && <p className="notice notice-error">{loadError}</p>}

        {!reviewing && currentRules && (
          <div
            className="settings-tabs"
            role="tablist"
            aria-label={t.sectionsAria}
          >
            {TABS.filter((x) => x.id !== "tiempo" || newClausesDeployed).map(
              (x) => (
                <button
                  key={x.id}
                  role="tab"
                  aria-selected={tab === x.id}
                  className={`settings-tab${tab === x.id ? " is-on" : ""}${x.id === "wallet" ? " is-danger" : ""}`}
                  onClick={() => setTab(x.id)}
                >
                  {t.tabs[x.id]}
                </button>
              ),
            )}
          </div>
        )}

        {!reviewing && currentRules && (
          <div className="modal-body" role="tabpanel">
            <div key={tab} ref={paneFade} className={`tab-pane slide-${slide}`}>
              {tab === "clausulas" && (
                <ClausesTab
                  current={currentToggles}
                  draft={draftToggles}
                  onToggle={toggleClause}
                  onGoTo={setTab}
                  unavailable={
                    newClausesDeployed ? [] : ["hours", "payCount", "expiry"]
                  }
                />
              )}
              {tab === "topes" && (
                <>
                  <section
                    id="settings-cap"
                    className={focus === "cap" ? "is-focus" : undefined}
                  >
                    <h3>{t.h1}</h3>
                    <p className="setting-help">
                      {t.h1Help}
                    </p>
                    {capLocked && (
                      <p className="notice notice-warn small">
                        {t.capLockedNote(toAda(wallet.cap!.spentThisPeriod), capOpensAt)}
                      </p>
                    )}
                    <div className="choice-grid">
                      {record.deployment.capMenuAda.map((ada) => {
                        const selected =
                          (pendingCapAda ?? currentCapAda) === ada;
                        const tag =
                          currentCapAda === null || ada === currentCapAda
                            ? "actual"
                            : ada > currentCapAda
                              ? "afloja"
                              : "endurece";
                        const tagText =
                          tag === "actual" ? t.tagCurrent : tag === "afloja" ? t.tagLoosen : t.tagTighten;
                        return (
                          <button
                            key={ada}
                            role="radio"
                            aria-checked={selected}
                            className={`choice${selected ? " is-selected" : ""}`}
                            disabled={capLocked && ada !== currentCapAda}
                            onClick={() =>
                              setPendingCapAda(
                                ada === currentCapAda ? null : ada,
                              )
                            }
                          >
                            <span className="choice-value num">{ada}</span>
                            <span className={`choice-tag tag-${tag}`}>
                              {tagText}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section
                    id="settings-paymentCap"
                    className={focus === "paymentCap" ? "is-focus" : undefined}
                  >
                    <h3>{t.h8}</h3>
                    <p className="setting-help">
                      {t.h8Help}
                    </p>
                    <div className="choice-grid">
                      {[
                        ...paymentCapMenu(record).map(
                          (a) => a as number | null,
                        ),
                        null,
                      ].map((ada) => {
                        const effective =
                          pendingPaymentCap !== undefined
                            ? pendingPaymentCap
                            : currentPaymentCap;
                        const selected = effective === ada;
                        return (
                          <button
                            key={ada ?? "none"}
                            role="radio"
                            aria-checked={selected}
                            className={`choice${selected ? " is-selected" : ""}`}
                            disabled={ada !== null && !selected && ada > effCap}
                            title={
                              ada !== null && ada > effCap
                                ? t.h8Title(effCap)
                                : undefined
                            }
                            onClick={() =>
                              setPendingPaymentCap(
                                ada === currentPaymentCap ? undefined : ada,
                              )
                            }
                          >
                            <span className="choice-value num">
                              {ada === null ? t.none : ada}
                            </span>
                            <span className="choice-tag">
                              {ada === currentPaymentCap
                                ? t.tagCurrent
                                : ada === null
                                  ? t.noCap
                                  : "tADA"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section
                    id="settings-approval"
                    className={focus === "approval" ? "is-focus" : undefined}
                  >
                    <h3>{t.h5}</h3>
                    <p className="setting-help">
                      {t.h5Help}
                    </p>
                    <div className="choice-grid">
                      {[
                        ...approvalMenu(record).map((a) => a as number | null),
                        null,
                      ].map((ada) => {
                        const effective =
                          pendingApproval !== undefined
                            ? pendingApproval
                            : currentApproval;
                        const selected = effective === ada;
                        return (
                          <button
                            key={ada ?? "none"}
                            role="radio"
                            aria-checked={selected}
                            className={`choice${selected ? " is-selected" : ""}`}
                            disabled={
                              ada !== null &&
                              !selected &&
                              (ada >= effCap ||
                                (effPaymentCap !== null &&
                                  ada >= effPaymentCap))
                            }
                            title={
                              ada !== null && ada >= effCap
                                ? t.h5Title(effCap)
                                : undefined
                            }
                            onClick={() =>
                              setPendingApproval(
                                ada === currentApproval ? undefined : ada,
                              )
                            }
                          >
                            <span className="choice-value num">
                              {ada === null ? t.none : `> ${ada}`}
                            </span>
                            <span className="choice-tag">
                              {ada === currentApproval
                                ? t.tagCurrent
                                : ada === null
                                  ? t.noApproval
                                  : "tADA"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </>
              )}
              {tab === "comercios" && (
                <div
                  className={`merchant-sub is-${merchantSub}`}
                  role="tablist"
                  aria-label={t.merchantsAria}
                >
                  <span className="merchant-sub-thumb" aria-hidden="true" />
                  <button
                    role="tab"
                    aria-selected={merchantSub === "lista"}
                    className={merchantSub === "lista" ? "is-on" : ""}
                    onClick={() => setMerchantSub("lista")}
                  >
                    {t.subList}
                  </button>
                  <button
                    role="tab"
                    aria-selected={merchantSub === "topes"}
                    className={merchantSub === "topes" ? "is-on" : ""}
                    onClick={() => setMerchantSub("topes")}
                  >
                    {t.subCaps}
                  </button>
                </div>
              )}
              {tab === "comercios" && merchantSub === "lista" && (
                <section
                  id="settings-merchants"
                  className={focus === "merchants" ? "is-focus" : undefined}
                >
                  <h3>{t.h2}</h3>
                  <ul className="merchant-list">
                    {wallet.merchants.map((m) => {
                      const removing = removedMerchants.includes(m);
                      return (
                        <li
                          key={m}
                          className={`merchant-item${removing ? " is-removing" : ""}`}
                        >
                          <span className="merchant-name">
                            {getMerchantMeta(m)?.name ?? t.merchantDefault}
                          </span>
                          <span className="merchant-addr" title={m}>
                            {shortAddress(m)}
                            <CopyButton value={m} label={t.copyMerchant} />
                          </span>
                          <button
                            className="btn-ghost"
                            onClick={() => toggleRemove(m)}
                          >
                            {removing ? t.keep : t.remove}
                          </button>
                        </li>
                      );
                    })}
                    {pendingMerchants.map((m) => (
                      <li
                        key={m.address}
                        className="merchant-item merchant-pending"
                      >
                        <span className="merchant-name">
                          {escapeForDisplay(m.name) || t.newMerchant}
                        </span>
                        <span className="merchant-addr" title={m.address}>
                          {shortAddress(m.address)}
                          <CopyButton value={m.address} label={t.copyMerchant} />
                          {" · "}
                          {m.cap && Number(m.cap) < effCap
                            ? t.capOf(m.cap)
                            : t.capGeneral}
                        </span>
                        <button
                          className="btn-ghost"
                          onClick={() =>
                            setPendingMerchants((p) =>
                              p.filter((x) => x.address !== m.address),
                            )
                          }
                        >
                          {t.undo}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="add-merchant-form">
                    <input
                      type="text"
                      placeholder={t.phAddr}
                      aria-label={t.ariaAddr}
                      value={addrDraft}
                      onChange={(e) => setAddrDraft(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder={t.phName}
                      aria-label={t.ariaName}
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                    />
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={effCap}
                      step={1}
                      placeholder={t.phCap(effCap)}
                      aria-label={t.ariaCap}
                      aria-describedby="new-merchant-cap-help"
                      title={t.titleCap}
                      value={capDraft}
                      onChange={(e) => setCapDraft(e.target.value)}
                      className="add-merchant-cap"
                    />
                    <button
                      className="btn btn-small"
                      onClick={addMerchant}
                      disabled={!addrDraft.trim() || newCapInvalid}
                    >
                      {t.add}
                    </button>
                  </div>
                  <p
                    id="new-merchant-cap-help"
                    className={
                      newCapInvalid
                        ? "notice notice-error small"
                        : "setting-help"
                    }
                  >
                    {newCapInvalid
                      ? t.capInvalid(effCap)
                      : newCapAtPeriod
                        ? t.capAtPeriod(capDraft.trim(), effCap)
                        : t.capOptional(effCap)}
                  </p>
                  {pendingMerchants.some(
                    (m) => m.cap && Number(m.cap) >= effCap,
                  ) && (
                    <p className="setting-help">
                      {t.capIgnored(
                        pendingMerchants
                          .filter((m) => m.cap && Number(m.cap) >= effCap)
                          .map((m) => escapeForDisplay(m.name) || t.newMerchant)
                          .join(", "),
                        effCap,
                      )}
                    </p>
                  )}
                  {addrError && (
                    <p className="notice notice-error small">{addrError}</p>
                  )}
                </section>
              )}
              {tab === "comercios" && merchantSub === "topes" && (
                <section
                  id="settings-merchantCaps"
                  className={focus === "merchantCaps" ? "is-focus" : undefined}
                >
                  <h3>{t.h9}</h3>
                  {pendingMerchants.length > 0 && (
                    <p className="setting-help">
                      {t.h9Pending}
                    </p>
                  )}
                  <p className="setting-help">
                    {t.h9Help(effCap)}
                  </p>
                  <ul className="merchant-list">
                    {wallet.merchants.map((m) => (
                      <li key={m} className="merchant-item merchant-cap-row">
                        <label className="merchant-name" htmlFor={`mcap-${m}`}>
                          {getMerchantMeta(m)?.name ?? shortAddress(m)}
                        </label>
                        <input
                          id={`mcap-${m}`}
                          className="num"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={effCap}
                          step={1}
                          placeholder={t.noCap}
                          value={merchantCapsDraft[m] ?? ""}
                          onChange={(e) =>
                            setPendingMerchantCaps({
                              ...merchantCapsDraft,
                              [m]: e.target.value.trim(),
                            })
                          }
                        />
                        <span className="merchant-addr">tADA</span>
                      </li>
                    ))}
                  </ul>
                  {merchantCapsInvalid && (
                    <p className="notice notice-error small">
                      {t.h9Invalid(effCap)}
                    </p>
                  )}
                </section>
              )}
              {tab === "tiempo" && (
                <>
                  <section
                    id="settings-hours"
                    className={focus === "hours" ? "is-focus" : undefined}
                  >
                    <h3>{t.h10}</h3>
                    <p className="setting-help">
                      {t.h10Help}
                    </p>
                    <div className="choice-grid">
                      {[
                        ...hoursMenu(record).map(
                          (w) => w as HoursWindow | null,
                        ),
                        null,
                      ].map((w) => {
                        const selected = sameWindow(effHours, w);
                        return (
                          <button
                            key={w ? `${w.fromHour}-${w.toHour}` : "none"}
                            role="radio"
                            aria-checked={selected}
                            className={`choice${selected ? " is-selected" : ""}`}
                            title={
                              w
                                ? t.hoursTitle(w.fromHour, w.toHour)
                                : undefined
                            }
                            onClick={() =>
                              setPendingHours(
                                sameWindow(w, currentHours) ? undefined : w,
                              )
                            }
                          >
                            <span className="choice-value num">
                              {w ? hoursAr(w, lang) : t.none}
                            </span>
                            <span className="choice-tag">
                              {sameWindow(w, currentHours)
                                ? t.tagCurrent
                                : w === null
                                  ? t.noHours
                                  : t.tagAR}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {hoursChanged &&
                      effHours &&
                      !insideWindow(effHours, now) && (
                        <p className="notice notice-warn small">
                          {t.outsideWindow}
                        </p>
                      )}
                  </section>

                  <section
                    id="settings-payCount"
                    className={focus === "payCount" ? "is-focus" : undefined}
                  >
                    <h3>{t.h11}</h3>
                    <p className="setting-help">
                      {t.h11Help}
                      {wallet.payCount
                        ? t.h11Count(wallet.payCount.countThisPeriod)
                        : ""}
                    </p>
                    <div className="choice-grid">
                      {[
                        ...paymentCountMenu(record).map(
                          (n) => n as number | null,
                        ),
                        null,
                      ].map((n) => {
                        const selected = effPayCount === n;
                        return (
                          <button
                            key={n ?? "none"}
                            role="radio"
                            aria-checked={selected}
                            className={`choice${selected ? " is-selected" : ""}`}
                            onClick={() =>
                              setPendingPayCount(
                                n === currentPayCount ? undefined : n,
                              )
                            }
                          >
                            <span className="choice-value num">
                              {n === null ? t.none : n}
                            </span>
                            <span className="choice-tag">
                              {n === currentPayCount
                                ? t.tagCurrent
                                : n === null
                                  ? t.noLimit
                                  : t.payments}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section
                    id="settings-expiry"
                    className={focus === "expiry" ? "is-focus" : undefined}
                  >
                    <h3>{t.h12}</h3>
                    <p className="setting-help">
                      {t.h12Help}
                    </p>
                    {currentExpiry !== null && currentExpiry <= now && (
                      <p className="notice notice-warn small">
                        {t.expired(formatDate(currentExpiry, lang))}
                      </p>
                    )}
                    <div className="add-merchant-form">
                      <input
                        type="datetime-local"
                        aria-label={t.ariaExpiry}
                        value={expiryText}
                        min={toLocalInput(now + 600_000)}
                        onChange={(e) => setExpiryDraft(e.target.value)}
                      />
                      <button
                        className="btn btn-small"
                        onClick={() => setExpiryDraft("")}
                        disabled={expiryText === ""}
                      >
                        {t.noExpiry}
                      </button>
                    </div>
                  </section>
                </>
              )}
              {tab === "wallet" && (
                <section className="danger-zone">
                  <h3>{t.hClose}</h3>
                  <p className="setting-help">
                    {t.hCloseHelp}
                  </p>
                  {laceWallet ? (
                    <CloseWalletControl onClose={onCloseWallet} />
                  ) : (
                    <p className="setting-help">
                      {t.closeNeedsLace}
                    </p>
                  )}
                </section>
              )}
            </div>

            {signError && (
              <p className="notice notice-warn" role="alert">
                {signError}
              </p>
            )}
            {conflicts.length > 0 && (
              <div className="notice notice-warn conflicts">
                {conflicts.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
            )}
            <div className="modal-foot">
              <span className="setting-help">
                {hasPending
                  ? t.unsignedFoot(changes.length)
                  : t.noChanges}
              </span>
              <button
                className="btn btn-primary"
                disabled={
                  !hasPending || merchantCapsInvalid || conflicts.length > 0
                }
                onClick={() => {
                  setSignError(null);
                  setReviewing(true);
                }}
              >
                {t.review}
              </button>
            </div>
          </div>
        )}

        {reviewing && sentTx && (
          <div className="modal-body">
            <h3>{t.sentTitle}</h3>
            <ul className="review-list">
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <p className="notice" role="status">
              {t.sentNote(sentTx.slice(0, 12))}
            </p>
            <div className="modal-foot">
              <span />
              <button className="btn btn-primary" onClick={closeNow}>
                {t.backContract}
              </button>
            </div>
          </div>
        )}

        {reviewing && !sentTx && (
          <div className="modal-body">
            <h3>{t.reviewTitle}</h3>
            <ul className="review-list">
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            {!laceWallet && (
              <p className="notice notice-warn">
                {t.needLace}
              </p>
            )}
            {signing && phase === "sign" && (
              <p className="setting-help">
                {t.laceWindow}
              </p>
            )}
            {signError && <p className="notice notice-error">{signError}</p>}
            <div className="modal-foot">
              <button
                className="btn"
                onClick={() => {
                  setSignError(null);
                  setReviewing(false);
                }}
                disabled={signing}
              >
                {t.back}
              </button>
              <button
                className="btn btn-primary"
                onClick={confirmAndSign}
                disabled={!laceWallet || signing}
              >
                {signing
                  ? t.phases[phase]
                  : t.signLace}
              </button>
            </div>
          </div>
        )}
      </>,
  );
}
