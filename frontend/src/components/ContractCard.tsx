import { useCallback, useEffect, useRef } from "react";
import type { UlyssesFailure, WalletState } from "ulysses-off-chain";
import { hoursAr } from "../lib/clauses";
import { formatAda, shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";
import { useScrollFade } from "../lib/useScrollFade";
import { savedLang, useLang, type Lang } from "../lib/lang";

const T = {
  es: {
    locale: "es-AR",
    perHour: "por hora",
    perDay: "por día",
    everyMin: (n: number) => `cada ${n} min`,
    noPeriodCap: "Sin tope por período",
    capDetail: "Lo máximo que el agente puede gastar por período.",
    merchants: (n: number) => `${n} comercio${n === 1 ? "" : "s"}`,
    onlyPay: (names: string) => `Solo puede pagarle a ${names}.`,
    payNobody: "No le puede pagar a nadie.",
    never: "Nunca a sí mismo",
    neverDetail: "La plata de la wallet no puede volver al agente.",
    frozen: "Congelada",
    canFreeze: "Se puede congelar",
    frozenDetail: "Ningún pago sale hasta que la descongeles.",
    freezeDetail: "Al instante, con el interruptor de arriba; el agente también puede congelarse solo.",
    signAbove: (n: number) => `Firma si pasa ${n} tADA`,
    noApproval: "Sin aprobación",
    approvalDetail: "Los pagos grandes esperan que el dueño los apruebe con Lace.",
    factory: "Límites de fábrica",
    factoryDetail: (ceiling: number, p: string) => `Techo de ${ceiling} tADA ${p} y cierre solo a la dirección de recuperación. No los cambia nadie.`,
    fee: "Comisión 0,3 %",
    feeDetail: "Por pago, mínimo 1 tADA, cobrada por el contrato.",
    maxPer: (n: number) => `Máximo ${n} tADA por pago`,
    noPaymentCap: "Sin tope por pago",
    paymentCapDetail: "Un solo pago no puede pasar este monto, aunque quede tope en el período.",
    merchantCap: "Tope por comercio",
    noMerchantCap: "Sin tope por comercio",
    of: "de",
    anyMerchantCap: "Cada comercio puede cobrar hasta el tope general.",
    paysFrom: (h: string) => `Paga de ${h}`,
    and: " y ",
    noHours: "Sin horario",
    hoursDetail: (utc: string) => `Fuera de esa franja (hora argentina) ningún pago sale. En UTC: ${utc}.`,
    utcRange: (a: number, b: number) => `${a} a ${b}`,
    anyHour: "El agente puede pagar a cualquier hora.",
    upTo: (n: number, p: string) => `Hasta ${n} pagos ${p}`,
    noCount: "Sin límite de pagos",
    countDetail: (c: number, m: number) => `Lleva ${c} de ${m} en este período.`,
    noCountDetail: "No hay un máximo de pagos por período.",
    noExpiry: "La llave no vence",
    expired: "Llave del agente vencida",
    expires: (d: string) => `Llave vence ${d}`,
    expiryNone: "El agente puede pagar hasta que lo revoques.",
    expiryDetail: "Desde esa fecha el agente no puede pagar; la renovás en Ajustes.",
    inForce: "Cláusulas en vigor",
    change: "Cambiar el contrato",
    ownerOnly: "Solo el dueño lo cambia: conectá Lace con una llave de dueño. Cada cambio se firma y queda en la cadena.",
  },
  en: {
    locale: "en-US",
    perHour: "per hour",
    perDay: "per day",
    everyMin: (n: number) => `every ${n} min`,
    noPeriodCap: "No cap per period",
    capDetail: "The most the agent can spend per period.",
    merchants: (n: number) => `${n} merchant${n === 1 ? "" : "s"}`,
    onlyPay: (names: string) => `It can only pay ${names}.`,
    payNobody: "It cannot pay anyone.",
    never: "Never to itself",
    neverDetail: "The wallet's money cannot go back to the agent.",
    frozen: "Frozen",
    canFreeze: "Can be frozen",
    frozenDetail: "No payment goes out until you unfreeze it.",
    freezeDetail: "Instantly, with the switch above; the agent can also freeze itself.",
    signAbove: (n: number) => `Signature above ${n} tADA`,
    noApproval: "No approval",
    approvalDetail: "Large payments wait for the owner to approve them with Lace.",
    factory: "Factory limits",
    factoryDetail: (ceiling: number, p: string) => `Ceiling of ${ceiling} tADA ${p}, and closing only to the recovery address. Nobody can change them.`,
    fee: "Fee 0.3 %",
    feeDetail: "Per payment, minimum 1 tADA, charged by the contract.",
    maxPer: (n: number) => `Up to ${n} tADA per payment`,
    noPaymentCap: "No cap per payment",
    paymentCapDetail: "A single payment cannot go over this amount, even if cap is left in the period.",
    merchantCap: "Cap per merchant",
    noMerchantCap: "No cap per merchant",
    of: "of",
    anyMerchantCap: "Each merchant can be paid up to the general cap.",
    paysFrom: (h: string) => `Pays ${h}`,
    and: " and ",
    noHours: "No hours",
    hoursDetail: (utc: string) => `Outside that window (Argentina time) no payment goes out. In UTC: ${utc}.`,
    utcRange: (a: number, b: number) => `${a} to ${b}`,
    anyHour: "The agent can pay at any hour.",
    upTo: (n: number, p: string) => `Up to ${n} payments ${p}`,
    noCount: "No payment limit",
    countDetail: (c: number, m: number) => `${c} of ${m} used in this period.`,
    noCountDetail: "There is no maximum number of payments per period.",
    noExpiry: "The key does not expire",
    expired: "Agent key expired",
    expires: (d: string) => `Key expires ${d}`,
    expiryNone: "The agent can pay until you revoke it.",
    expiryDetail: "From that date the agent cannot pay; you renew it in Settings.",
    inForce: "Clauses in force",
    change: "Change the contract",
    ownerOnly: "Only the owner can change it: connect Lace with an owner key. Every change is signed and stays on the chain.",
  },
} as const;

export type EditSection =
  | "clauses"
  | "cap"
  | "paymentCap"
  | "approval"
  | "merchants"
  | "merchantCaps"
  | "hours"
  | "payCount"
  | "expiry";

interface Line {
  n: number;
  clause: UlyssesFailure;
  text: string;
  detail: string;
}

const whole = (lovelace: bigint) => Number(lovelace / 1_000_000n);

function per(intervalMs: number, lang: Lang): string {
  const t = T[lang];
  if (intervalMs === 3_600_000) return t.perHour;
  if (intervalMs === 86_400_000) return t.perDay;
  return t.everyMin(Math.round(intervalMs / 60_000));
}

function name(address: string): string {
  return getMerchantMeta(address)?.name ?? shortAddress(address);
}

function linesFor(
  wallet: WalletState,
  intervalMs: number,
  ceilingAda: number,
  lang: Lang = savedLang(),
): Line[] {
  const t = T[lang];
  const p = per(intervalMs, lang);
  // Only the clauses in force: an optional one that was never added does not show.
  const absent = new Set<number>([
    ...(wallet.bigPaymentThreshold === null ? [5] : []),
    ...(wallet.paymentCap === null ? [8] : []),
    ...(wallet.merchantCaps.length ? [] : [9]),
    ...(wallet.hours.length ? [] : [10]),
    ...(wallet.payCount ? [] : [11]),
    ...(wallet.expiresAt === null ? [12] : []),
  ]);
  const all: Line[] = [
    {
      n: 1,
      clause: "cap",
      text: wallet.cap
        ? `${whole(wallet.cap.lovelace)} tADA ${p}`
        : t.noPeriodCap,
      detail: t.capDetail,
    },
    {
      n: 2,
      clause: "merchant",
      text: t.merchants(wallet.merchants.length),
      detail: wallet.merchants.length
        ? t.onlyPay(wallet.merchants.map(name).join(", "))
        : t.payNobody,
    },
    {
      n: 3,
      clause: "self",
      text: t.never,
      detail: t.neverDetail,
    },
    {
      n: 4,
      clause: "frozen",
      text: wallet.frozen ? t.frozen : t.canFreeze,
      detail: wallet.frozen ? t.frozenDetail : t.freezeDetail,
    },
    {
      n: 5,
      clause: "approval",
      text:
        wallet.bigPaymentThreshold !== null
          ? t.signAbove(whole(wallet.bigPaymentThreshold))
          : t.noApproval,
      detail: t.approvalDetail,
    },
    {
      n: 6,
      clause: "admin",
      text: t.factory,
      detail: t.factoryDetail(ceilingAda, p),
    },
    {
      n: 7,
      clause: "fee",
      text: t.fee,
      detail: t.feeDetail,
    },
    {
      n: 8,
      clause: "paymentCap",
      text:
        wallet.paymentCap !== null
          ? t.maxPer(whole(wallet.paymentCap))
          : t.noPaymentCap,
      detail: t.paymentCapDetail,
    },
    {
      n: 9,
      clause: "merchantCap",
      text: wallet.merchantCaps.length
        ? t.merchantCap
        : t.noMerchantCap,
      detail: wallet.merchantCaps.length
        ? wallet.merchantCaps
            .map(
              (c) =>
                `${name(c.merchant)}: ${formatAda(c.spentThisPeriod)} ${t.of} ${formatAda(c.lovelace)}`,
            )
            .join(" · ")
        : t.anyMerchantCap,
    },
    {
      n: 10,
      clause: "hours",
      text: wallet.hours.length
        ? wallet.hours.map((w) => t.paysFrom(hoursAr(w, lang))).join(t.and)
        : t.noHours,
      detail: wallet.hours.length
        ? t.hoursDetail(wallet.hours.map((w) => t.utcRange(w.fromHour, w.toHour)).join(", "))
        : t.anyHour,
    },
    {
      n: 11,
      clause: "payCount",
      text: wallet.payCount
        ? t.upTo(wallet.payCount.max, p)
        : t.noCount,
      detail: wallet.payCount
        ? t.countDetail(wallet.payCount.countThisPeriod, wallet.payCount.max)
        : t.noCountDetail,
    },
    {
      n: 12,
      clause: "expired",
      text:
        wallet.expiresAt === null
          ? t.noExpiry
          : wallet.expiresAt <= Date.now()
            ? t.expired
            : t.expires(formatDate(wallet.expiresAt, lang)),
      detail:
        wallet.expiresAt === null
          ? t.expiryNone
          : t.expiryDetail,
    },
  ];
  return all.filter((l) => !absent.has(l.n));
}

function formatDate(ms: number, lang: Lang): string {
  return new Date(ms).toLocaleString(T[lang].locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

/** The numbers of the clauses a payment goes through ("§1 §2 §3 §7 ok"): every one in force but the factory limits. */
export function paymentClauses(wallet: WalletState | null, intervalMs: number): number[] {
  if (!wallet) return [];
  return linesFor(wallet, intervalMs, 0)
    .map((l) => l.n)
    .filter((n) => n !== 6);
}

/** How many clauses are in force: the tab says "Contrato · N". */
export function clauseCount(wallet: WalletState | null, intervalMs: number): number | null {
  return wallet ? linesFor(wallet, intervalMs, 0).length : null;
}

/** Contrato tab of the side panel: the clauses in force, read-only. Changes go through /ajustes. */
export function ContractTab({
  wallet,
  intervalMs,
  ceilingAda,
  activeClause,
  shake,
  canEdit,
  onOpenSettings,
}: {
  wallet: WalletState | null;
  intervalMs: number;
  ceilingAda: number;
  activeClause: UlyssesFailure | null;
  shake: boolean;
  canEdit: boolean;
  onOpenSettings: () => void;
}) {
  const { lang } = useLang();
  const t = T[lang];
  const fade = useScrollFade<HTMLUListElement>();
  const list = useRef<HTMLUListElement | null>(null);
  const setList = useCallback(
    (el: HTMLUListElement | null) => {
      list.current = el;
      fade(el);
    },
    [fade],
  );
  const lines = wallet ? linesFor(wallet, intervalMs, ceilingAda, lang) : [];

  // Bring the clause that just stopped a payment into view.
  useEffect(() => {
    const ul = list.current;
    const hit = ul?.querySelector<HTMLLIElement>(".pn-clause.is-hit");
    if (!ul || !hit) return;
    ul.scrollTo({
      top: hit.offsetTop - ul.offsetTop - (ul.clientHeight - hit.offsetHeight) / 2,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [activeClause]);

  return (
    <div className="pn-contract">
      {wallet ? (
        <ul className="pn-clauses pn-scroll" ref={setList} aria-label={t.inForce}>
          {lines.map((l) => {
            const hit = activeClause === l.clause;
            return (
              <li key={l.n} className={`pn-clause${hit ? " is-hit" : ""}${hit && shake ? " shake" : ""}`}>
                <span className="pn-clause-n num">§{l.n}</span>
                <span className="pn-clause-body">
                  <span className="pn-clause-text">{l.text}</span>
                  <span className="pn-clause-detail">{l.detail}</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="pn-skeletons" aria-busy="true">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      )}
      <div className="pn-contract-foot">
        <button
          type="button"
          className="pn-btn pn-btn-solid"
          onClick={onOpenSettings}
          data-open-settings=""
          disabled={!canEdit}
          aria-describedby={canEdit ? undefined : "contract-why"}
        >
          {t.change}
        </button>
        {!canEdit && (
          <p id="contract-why" className="pn-note">
            {t.ownerOnly}
          </p>
        )}
      </div>
    </div>
  );
}
