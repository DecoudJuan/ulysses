import { useEffect, useState } from "react";
import type { WalletState } from "ulysses-off-chain";
import { formatAda } from "../lib/format";
import { AgentDotMatrix, type AgentState } from "./AgentDotMatrix";
import { AgentTarjeta } from "./AgentTarjeta";
import type { AgentLook } from "../lib/prefs";

// Below this the agent key cannot cover many more network fees.
const AGENT_FEE_LOW_LOVELACE = 5_000_000n;

const ada = (lovelace: bigint) => Number(lovelace) / 1_000_000;
const fmt = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });

/** Left column, top: the animated agent and what it can still spend. */
export function AgentCard({
  agentState,
  wallet,
  agentLovelace,
  look = "puntos",
  walletAddress = "",
  perLabel = "por hora",
  clauseN,
}: {
  agentState: AgentState;
  wallet: WalletState | null;
  agentLovelace: bigint | null;
  look?: AgentLook;
  walletAddress?: string;
  perLabel?: string;
  clauseN?: number;
}) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  const cap = wallet?.cap ?? null;
  const left = cap ? Math.max(0, ada(cap.lovelace) - ada(cap.spentThisPeriod)) : null;
  const ratio = cap && cap.lovelace > 0n ? Math.min(1, ada(cap.spentThisPeriod) / ada(cap.lovelace)) : 0;
  const tone = ratio >= 0.95 ? "bad" : ratio >= 0.7 ? "warn" : "ok";
  const lowAgent = agentLovelace !== null && agentLovelace < AGENT_FEE_LOW_LOVELACE;

  return (
    <section className="panel glass agent-card" data-column="agente" aria-label="Agente y presupuesto">
      <div className="agent-face-wrap">
      {look === "tarjeta" ? (
        <AgentTarjeta
          state={agentState}
          last4={walletAddress.slice(-4).toUpperCase() || "0000"}
          capText={cap ? `Tope ${fmt(ada(cap.lovelace))} tADA ${perLabel}` : "Sin tope"}
          clauseN={clauseN}
        />
      ) : (
        <AgentDotMatrix state={agentState} />
      )}
      </div>

      {cap && left !== null ? (
        <div className="agent-budget">
          <span className="agent-budget-label">Puede gastar esta hora</span>
          <div className="agent-budget-figure">
            <span className="agent-budget-big num">{fmt(left)} tADA</span>
            <span className="agent-budget-of num">de {fmt(ada(cap.lovelace))}</span>
          </div>
          <div
            className={`budget-bar tone-${tone}`}
            role="progressbar"
            aria-label="Gastado en este período"
            aria-valuemin={0}
            aria-valuemax={ada(cap.lovelace)}
            aria-valuenow={ada(cap.spentThisPeriod)}
          >
            <span style={{ width: `${ratio * 100}%` }} />
          </div>
          <div className="agent-budget-facts">
            <span>
              Se renueva a las{" "}
              <b className="num">
                {new Date(cap.periodEnd).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}
              </b>
            </span>
            {wallet && (
              <span>
                Saldo de la wallet <b className="num">{formatAda(wallet.lovelace)}</b>
              </span>
            )}
            {agentLovelace !== null && (
              <span className={lowAgent ? "is-warn" : undefined} title="La llave del agente paga las comisiones de red de cada pago">
                Para comisiones <b className="num">{formatAda(agentLovelace)}</b>
              </span>
            )}
          </div>
          {wallet?.frozen && <p className="notice notice-warn small">La wallet está congelada.</p>}
        </div>
      ) : (
        <div className="agent-budget" aria-busy="true">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      )}
    </section>
  );
}
