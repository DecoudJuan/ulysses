import { useEffect, useState } from "react";
import type { WalletState } from "ulysses-off-chain";
import { formatAda, formatCountdown } from "../lib/format";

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
    return (
      <div className="budget" aria-busy="true">
        <div className="skeleton-row" />
        <div className="skeleton-row" />
      </div>
    );
  }

  if (!wallet.cap) {
    return <p className="muted">Esta wallet no tiene un tope configurado.</p>;
  }

  const { lovelace: cap, spentThisPeriod, periodEnd } = wallet.cap;
  const capAda = Number(cap) / 1_000_000;
  const spentAda = Number(spentThisPeriod) / 1_000_000;
  const remainingAda = Math.max(0, capAda - spentAda);
  const usedRatio = capAda === 0 ? 0 : Math.min(1, spentAda / capAda);
  const tone = usedRatio >= 0.95 ? "bad" : usedRatio >= 0.7 ? "warn" : "ok";

  const usd = unit === "usd";
  const leftMain = usd ? remainingAda * EXAMPLE_ADA_USD : remainingAda;

  const cv = parseFloat(convVal) || 0;
  const convOut = convFromAda ? cv * EXAMPLE_ADA_USD : cv / EXAMPLE_ADA_USD;
  const lowAgent = agentLovelace !== null && agentLovelace < AGENT_FEE_LOW_LOVELACE;

  return (
    <div className="budget">
      <div className="budget-head">
        <span className="budget-title">Le queda en este período</span>
        <div className="seg-toggle well" role="radiogroup" aria-label="Moneda">
          <button role="radio" aria-checked={!usd} className={!usd ? "is-on" : ""} onClick={() => setUnit("ada")}>
            tADA
          </button>
          <button role="radio" aria-checked={usd} className={usd ? "is-on" : ""} onClick={() => setUnit("usd")}>
            tUSDM
          </button>
        </div>
      </div>

      <div className="budget-figure">
        <span className="budget-big num">{fmt(leftMain)}</span>
        <span className="budget-unit">{usd ? "tUSDM" : "tADA"}</span>
      </div>
      <span className="budget-alt num">
        {usd ? `≈ ${fmt(remainingAda)} tADA` : `≈ US$ ${fmt(remainingAda * EXAMPLE_ADA_USD)}`}
      </span>

      <div
        className={`budget-bar tone-${tone}`}
        role="progressbar"
        aria-label="Gastado en este período"
        aria-valuemin={0}
        aria-valuemax={capAda}
        aria-valuenow={spentAda}
      >
        <span style={{ width: `${usedRatio * 100}%` }} />
      </div>
      <div className="budget-stats num">
        <span>Usó {formatAda(spentThisPeriod)}</span>
        <span>Tope {formatAda(cap)}</span>
      </div>

      <dl className="budget-facts">
        <div>
          <dt>Se renueva en</dt>
          <dd className="num">{formatCountdown(periodEnd)}</dd>
        </div>
        {agentLovelace !== null && (
          <div className={lowAgent ? "is-warn" : undefined}>
            <dt>Llave del agente</dt>
            <dd className="num" title="Con esto paga las comisiones de red">
              {formatAda(agentLovelace)}
              {lowAgent && " · cargale ADA"}
            </dd>
          </div>
        )}
      </dl>

      <div className="converter">
        <div className="converter-row">
          <label htmlFor="conv-in" className="sr-only">
            Monto a convertir
          </label>
          <input id="conv-in" className="well num" type="number" min={0} value={convVal} onChange={(e) => setConvVal(e.target.value)} />
          <button className="btn btn-small" onClick={() => setConvFromAda((f) => !f)} title="Invertir">
            {convFromAda ? "ADA" : "US$"}
          </button>
          <span className="muted">=</span>
          <span className="num converter-out">{fmt(convOut)}</span>
          <span className="muted small">{convFromAda ? "US$" : "ADA"}</span>
        </div>
        <span className="converter-note">
          1 ADA = US$ {fmt(EXAMPLE_ADA_USD)}, precio de ejemplo. En producción sale de un oráculo on-chain (Orcfax o Charli3).
        </span>
      </div>

      {wallet.frozen && <p className="notice notice-warn">La wallet está congelada.</p>}
    </div>
  );
}
