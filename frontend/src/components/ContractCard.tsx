import { useCallback, useEffect, useRef } from "react";
import type { UlyssesFailure, WalletState } from "ulysses-off-chain";
import { hoursAr } from "../lib/clauses";
import { formatAda, shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";
import { useScrollFade } from "../lib/useScrollFade";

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

function per(intervalMs: number): string {
  if (intervalMs === 3_600_000) return "por hora";
  if (intervalMs === 86_400_000) return "por día";
  return `cada ${Math.round(intervalMs / 60_000)} min`;
}

function name(address: string): string {
  return getMerchantMeta(address)?.name ?? shortAddress(address);
}

function linesFor(
  wallet: WalletState,
  intervalMs: number,
  ceilingAda: number,
): Line[] {
  const p = per(intervalMs);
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
        : "Sin tope por período",
      detail: "Lo máximo que el agente puede gastar por período.",
    },
    {
      n: 2,
      clause: "merchant",
      text: `${wallet.merchants.length} comercio${wallet.merchants.length === 1 ? "" : "s"}`,
      detail: wallet.merchants.length
        ? `Sólo puede pagarle a ${wallet.merchants.map(name).join(", ")}.`
        : "No le puede pagar a nadie.",
    },
    {
      n: 3,
      clause: "self",
      text: "Nunca a sí mismo",
      detail: "La plata de la wallet no puede volver al agente.",
    },
    {
      n: 4,
      clause: "frozen",
      text: wallet.frozen ? "Congelada" : "Se puede congelar",
      detail: wallet.frozen
        ? "Ningún pago sale hasta que la descongeles."
        : "Al instante, con el interruptor de arriba; el agente también puede congelarse solo.",
    },
    {
      n: 5,
      clause: "approval",
      text:
        wallet.bigPaymentThreshold !== null
          ? `Firma si pasa ${whole(wallet.bigPaymentThreshold)} tADA`
          : "Sin aprobación",
      detail: "Los pagos grandes esperan que el dueño los apruebe con Lace.",
    },
    {
      n: 6,
      clause: "admin",
      text: "Límites de fábrica",
      detail: `Techo de ${ceilingAda} tADA ${p} y cierre sólo a la dirección de recuperación. No los cambia nadie.`,
    },
    {
      n: 7,
      clause: "fee",
      text: "Comisión 0,3 %",
      detail: "Por pago, mínimo 1 tADA, cobrada por el contrato.",
    },
    {
      n: 8,
      clause: "paymentCap",
      text:
        wallet.paymentCap !== null
          ? `Máximo ${whole(wallet.paymentCap)} tADA por pago`
          : "Sin tope por pago",
      detail:
        "Un solo pago no puede pasar este monto, aunque quede tope en el período.",
    },
    {
      n: 9,
      clause: "merchantCap",
      text: wallet.merchantCaps.length
        ? "Tope por comercio"
        : "Sin tope por comercio",
      detail: wallet.merchantCaps.length
        ? wallet.merchantCaps
            .map(
              (c) =>
                `${name(c.merchant)}: ${formatAda(c.spentThisPeriod)} de ${formatAda(c.lovelace)}`,
            )
            .join(" · ")
        : "Cada comercio puede cobrar hasta el tope general.",
    },
    {
      n: 10,
      clause: "hours",
      text: wallet.hours.length
        ? wallet.hours.map((w) => `Paga de ${hoursAr(w)}`).join(" y ")
        : "Sin horario",
      detail: wallet.hours.length
        ? `Fuera de esa franja (hora argentina) ningún pago sale. En UTC: ${wallet.hours.map((w) => `${w.fromHour} a ${w.toHour}`).join(", ")}.`
        : "El agente puede pagar a cualquier hora.",
    },
    {
      n: 11,
      clause: "payCount",
      text: wallet.payCount
        ? `Hasta ${wallet.payCount.max} pagos ${p}`
        : "Sin límite de pagos",
      detail: wallet.payCount
        ? `Lleva ${wallet.payCount.countThisPeriod} de ${wallet.payCount.max} en este período.`
        : "No hay un máximo de pagos por período.",
    },
    {
      n: 12,
      clause: "expired",
      text:
        wallet.expiresAt === null
          ? "La llave no vence"
          : wallet.expiresAt <= Date.now()
            ? "Llave del agente vencida"
            : `Llave vence ${formatDate(wallet.expiresAt)}`,
      detail:
        wallet.expiresAt === null
          ? "El agente puede pagar hasta que lo revoques."
          : "Desde esa fecha el agente no puede pagar; la renovás en Ajustes.",
    },
  ];
  return all.filter((l) => !absent.has(l.n));
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleString("es-AR", {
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
  const fade = useScrollFade<HTMLUListElement>();
  const list = useRef<HTMLUListElement | null>(null);
  const setList = useCallback(
    (el: HTMLUListElement | null) => {
      list.current = el;
      fade(el);
    },
    [fade],
  );
  const lines = wallet ? linesFor(wallet, intervalMs, ceilingAda) : [];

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
        <ul className="pn-clauses pn-scroll" ref={setList} aria-label="Cláusulas en vigor">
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
          Cambiar el contrato
        </button>
        {!canEdit && (
          <p id="contract-why" className="pn-note">
            Solo el dueño lo cambia: conectá Lace con una llave de dueño. Cada cambio se firma y queda en la cadena.
          </p>
        )}
      </div>
    </div>
  );
}
