import { useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import type { UlyssesFailure, WalletState } from "ulysses-off-chain";
import type { ApprovalRequest } from "../agent/useApprovalQueue";
import { formatAda, formatCountdown, shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";

export type EditSection = "cap" | "paymentCap" | "approval" | "merchants" | "merchantCaps";

interface Gate {
  n: number;
  clause: UlyssesFailure;
  title: string;
  param: string;
  edit?: EditSection;
}

function periodWord(intervalMs: number): string {
  if (intervalMs === 3_600_000) return "por hora";
  if (intervalMs === 86_400_000) return "por día";
  return `cada ${Math.round(intervalMs / 60_000)} min`;
}

function names(addresses: string[]): string {
  const n = addresses.map((a) => getMerchantMeta(a)?.name ?? shortAddress(a));
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}` : (n[0] ?? "");
}

function gatesFor(wallet: WalletState, intervalMs: number, ceilingAda: number): Gate[] {
  const per = periodWord(intervalMs);
  const cap = wallet.cap;
  const gates: Gate[] = [
    {
      n: 1,
      clause: "cap",
      title: cap ? `Hasta ${formatAda(cap.lovelace)} ${per}` : "Sin tope por período",
      param: cap ? `Usó ${formatAda(cap.spentThisPeriod)}. Se renueva en ${formatCountdown(cap.periodEnd)}.` : "El agente no tiene límite de gasto.",
      edit: "cap",
    },
    {
      n: 2,
      clause: "merchant",
      title: "Sólo estos comercios",
      param: wallet.merchants.length ? `${names(wallet.merchants)}.` : "Ninguno: no le puede pagar a nadie.",
      edit: "merchants",
    },
    { n: 3, clause: "self", title: "Nunca se paga a sí mismo", param: "La plata de la wallet no puede volver al agente." },
    {
      n: 4,
      clause: "frozen",
      title: wallet.frozen ? "Congelada" : "Se puede congelar al instante",
      param: wallet.frozen
        ? "Ningún pago sale hasta que la descongeles."
        : "Con el interruptor de arriba; el agente también puede congelarse solo.",
    },
    {
      n: 5,
      clause: "approval",
      title: wallet.bigPaymentThreshold !== null ? `Más de ${formatAda(wallet.bigPaymentThreshold)} espera tu firma` : "Sin aprobación para pagos grandes",
      param: "El agente pide, vos firmás con Lace.",
      edit: "approval",
    },
    {
      n: 6,
      clause: "admin",
      title: "Límites de fábrica",
      param: `Techo de ${ceilingAda} tADA ${per} y cierre sólo a la dirección de recuperación. No los cambia nadie.`,
    },
    { n: 7, clause: "fee", title: "Comisión del protocolo", param: "0,3 % por pago, mínimo 1 tADA, cobrada por el contrato." },
    {
      n: 8,
      clause: "paymentCap",
      title: wallet.paymentCap !== null ? `Ningún pago de más de ${formatAda(wallet.paymentCap)}` : "Sin tope por pago",
      param:
        wallet.paymentCap !== null
          ? "Aunque quede tope en el período, un solo pago no lo pasa."
          : "Un solo pago puede usar todo el tope del período.",
      edit: "paymentCap",
    },
    {
      n: 9,
      clause: "merchantCap",
      title: wallet.merchantCaps.length ? `Tope por comercio ${per}` : "Sin tope por comercio",
      param: wallet.merchantCaps.length
        ? wallet.merchantCaps
            .map((c) => `${getMerchantMeta(c.merchant)?.name ?? shortAddress(c.merchant)}: ${formatAda(c.spentThisPeriod)} de ${formatAda(c.lovelace)}`)
            .join(" · ")
        : "Cada comercio puede cobrar hasta el tope general.",
      edit: "merchantCaps",
    },
  ];
  return gates;
}

function useTick(ms: number) {
  const [, setN] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setN((n) => n + 1), ms);
    return () => window.clearInterval(id);
  }, [ms]);
}

export function RulesPane({
  wallet,
  intervalMs,
  ceilingAda,
  activeClause,
  shake,
  approvals,
  canEdit,
  onApprove,
  onReject,
  onEdit,
}: {
  wallet: WalletState | null;
  intervalMs: number;
  ceilingAda: number;
  activeClause: UlyssesFailure | null;
  shake: boolean;
  approvals: ApprovalRequest[];
  canEdit: boolean;
  onApprove: (req: ApprovalRequest) => void;
  onReject: (req: ApprovalRequest) => void;
  onEdit: (section: EditSection) => void;
}) {
  useTick(1000);

  return (
    <div className="rules">
      <div className="rules-head">
        <span className="rules-title">Reglas del contrato</span>
        <button
          className="icon-btn"
          onClick={() => onEdit("cap")}
          aria-label="Ajustes del contrato"
          title={canEdit ? "Ajustes del contrato" : "Conectá Lace como dueño para cambiar las reglas"}
        >
          <SlidersHorizontal size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      {approvals.slice(0, 1).map((req) => (
        <div key={req.id} className="request-card in">
          <strong className="request-kicker">El agente pide tu aprobación</strong>
          <span className="request-amount">
            <span className="num">{formatAda(req.lovelace)}</span> a {getMerchantMeta(req.to)?.name ?? shortAddress(req.to)}
          </span>
          <span className="request-why">Pasa el monto que puede pagar solo. Sin tu firma, el contrato no lo deja salir.</span>
          <div className="request-actions">
            <button className="btn btn-small" onClick={() => onReject(req)}>
              Rechazar
            </button>
            <button className="btn btn-small btn-primary" onClick={() => onApprove(req)}>
              Aprobar con Lace
            </button>
          </div>
        </div>
      ))}
      {approvals.length > 1 && <span className="request-more">{approvals.length - 1} pedidos más en espera</span>}

      {wallet ? (
        <ul className="gates">
          {gatesFor(wallet, intervalMs, ceilingAda).map((g) => {
            const hit = activeClause === g.clause;
            return (
              <li key={g.n} data-clause={g.clause} className={`gate${hit ? " gate-hit" : ""}${hit && shake ? " shake" : ""}`}>
                <span className="gate-n num">§{g.n}</span>
                <div className="gate-body">
                  <span className="gate-title">{g.title}</span>
                  <span className="gate-param">{g.param}</span>
                </div>
                {g.edit && (
                  <button
                    className="gate-edit"
                    onClick={() => onEdit(g.edit!)}
                    aria-label={`Cambiar §${g.n}`}
                    title={canEdit ? `Cambiar §${g.n}` : "Conectá Lace como dueño para cambiarla"}
                  >
                    Cambiar
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="gates-loading">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      )}
    </div>
  );
}
