import { useEffect, useState } from "react";
import type { WalletState } from "ulysses-off-chain";
import { formatAda, formatCountdown, formatUsdExample } from "../lib/format";

export function AllowanceCard({ wallet }: { wallet: WalletState | null }) {
  const [, forceTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  if (!wallet) {
    return <div className="card muted">Sin datos de la wallet todavía.</div>;
  }

  if (!wallet.cap) {
    return <div className="card muted">Esta wallet no tiene un tope configurado.</div>;
  }

  const { lovelace: cap, spentThisPeriod, periodEnd } = wallet.cap;
  const remaining = cap - spentThisPeriod;
  const usedRatio = cap === 0n ? 0 : Number(spentThisPeriod) / Number(cap);
  const level = usedRatio >= 0.95 ? "danger" : usedRatio >= 0.8 ? "warn" : "ok";

  return (
    <div className="card allowance-card">
      <h3>Le queda hoy</h3>
      <div className="allowance-bar-track">
        <div
          className={`allowance-bar-fill allowance-bar-${level}`}
          style={{ width: `${Math.min(100, usedRatio * 100)}%` }}
        />
      </div>
      <dl className="allowance-stats">
        <div>
          <dt>Tope</dt>
          <dd>{formatAda(cap)}</dd>
        </div>
        <div>
          <dt>Usado</dt>
          <dd>{formatAda(spentThisPeriod)}</dd>
        </div>
        <div>
          <dt>Disponible</dt>
          <dd>{formatAda(remaining > 0n ? remaining : 0n)}</dd>
        </div>
      </dl>
      <p className="muted small">{formatUsdExample(remaining > 0n ? remaining : 0n)}</p>
      <p className="muted small">Se renueva en {formatCountdown(periodEnd)} (00:00 UTC)</p>
      {wallet.frozen && <p className="notice notice-warn">La wallet está congelada.</p>}
    </div>
  );
}
