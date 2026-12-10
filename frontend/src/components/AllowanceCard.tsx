import { useEffect, useState } from "react";
import type { WalletState } from "ulysses-off-chain";
import { formatAda, formatCountdown } from "../lib/format";

const SEGMENTS = 20;
// Illustrative only, always captioned as such — never presented as a live
// quote. A real build would read this from an on-chain oracle (Orcfax,
// Charli3) the way the approved design reference itself says to.
const EXAMPLE_ADA_USD = 0.2;
// Below this the agent key cannot cover many more network fees.
const AGENT_FEE_LOW_LOVELACE = 5_000_000n;

function fmt(n: number): string {
  return n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function AllowanceCard({
  wallet,
  agentLovelace = null,
}: {
  wallet: WalletState | null;
  /** Balance of the agent's own key, which pays the network fees. Null when no key is loaded. */
  agentLovelace?: bigint | null;
}) {
  const [, forceTick] = useState(0);
  const [unit, setUnit] = useState<"ada" | "usd">("ada");
  const [convVal, setConvVal] = useState("10");
  const [convFromAda, setConvFromAda] = useState(true);

  useEffect(() => {
    const id = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  if (!wallet) {
    return <div className="card muted small skeleton-row" aria-label="Cargando el presupuesto…" />;
  }

  if (!wallet.cap) {
    return <div className="card muted">Esta wallet no tiene un tope configurado.</div>;
  }

  const { lovelace: cap, spentThisPeriod, periodEnd } = wallet.cap;
  const capAda = Number(cap) / 1_000_000;
  const spentAda = Number(spentThisPeriod) / 1_000_000;
  const remainingAda = Math.max(0, capAda - spentAda);
  const usedRatio = capAda === 0 ? 0 : spentAda / capAda;
  const filledSegments = Math.min(SEGMENTS, Math.round(usedRatio * SEGMENTS));
  const danger = usedRatio >= 0.95;

  const usd = unit === "usd";
  const leftMain = usd ? remainingAda * EXAMPLE_ADA_USD : remainingAda;
  const unitLabel = usd ? "tUSDM" : "tADA";

  const cv = parseFloat(convVal) || 0;
  const convOut = convFromAda ? cv * EXAMPLE_ADA_USD : cv / EXAMPLE_ADA_USD;

  return (
    <div className="card allowance-card">
      <div className="row-between">
        <h3>Le queda en este período</h3>
        <div className="budget-unit-toggle" role="radiogroup" aria-label="Moneda de la wallet">
          <button
            role="radio"
            aria-checked={!usd}
            className={`btn btn-small ${!usd ? "btn-tab-active" : "btn-tab"}`}
            onClick={() => setUnit("ada")}
          >
            tADA
          </button>
          <button
            role="radio"
            aria-checked={usd}
            className={`btn btn-small ${usd ? "btn-tab-active" : "btn-tab"}`}
            onClick={() => setUnit("usd")}
          >
            tUSDM
          </button>
        </div>
      </div>

      <div className="budget-figure">
        <span className="budget-figure-main">{fmt(leftMain)}</span>
        <span className="muted">{unitLabel}</span>
      </div>
      <span className="muted small">
        {usd ? `≈ ${fmt(remainingAda)} ADA · 1 tUSDM = 1 dólar` : `≈ US$ ${fmt(remainingAda * EXAMPLE_ADA_USD)}`}
      </span>

      <div
        className="segmented-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={SEGMENTS}
        aria-valuenow={filledSegments}
      >
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <span
            key={i}
            className={`segmented-bar-seg${i < filledSegments ? (danger ? " segmented-bar-seg-danger" : " segmented-bar-seg-filled") : ""}`}
          />
        ))}
      </div>
      <dl className="allowance-stats">
        <div>
          <dt>Usó</dt>
          <dd>{formatAda(spentThisPeriod)}</dd>
        </div>
        <div>
          <dt>Tope</dt>
          <dd>{formatAda(cap)}</dd>
        </div>
      </dl>
      <p className="muted small">Se renueva en {formatCountdown(periodEnd)}</p>

      {agentLovelace !== null && (
        <p className={agentLovelace < AGENT_FEE_LOW_LOVELACE ? "notice notice-warn" : "muted small"}>
          La llave del agente tiene {formatAda(agentLovelace)} para pagar las comisiones de red.
          {agentLovelace < AGENT_FEE_LOW_LOVELACE && " Cargale ADA: sin eso no puede pagar."}
        </p>
      )}

      <div className="converter">
        <h3 style={{ margin: 0 }}>Conversor</h3>
        <div className="converter-row">
          <input
            type="number"
            min={0}
            value={convVal}
            onChange={(e) => setConvVal(e.target.value)}
            aria-label="Monto a convertir"
          />
          <button className="btn btn-small" onClick={() => setConvFromAda((f) => !f)} title="Invertir">
            {convFromAda ? "ADA" : "US$"}
          </button>
          <span className="muted">=</span>
          <span className="num">{fmt(convOut)}</span>
          <span className="muted small">{convFromAda ? "US$" : "ADA"}</span>
        </div>
        <span className="muted small">
          1 ADA = US$ {fmt(EXAMPLE_ADA_USD)}. Precio de ejemplo: en la app real sale de un oráculo on-chain (Orcfax o
          Charli3) y se muestra con su hora.
        </span>
      </div>

      {wallet.frozen && <p className="notice notice-warn">La wallet está congelada.</p>}
    </div>
  );
}
