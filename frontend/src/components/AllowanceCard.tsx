import { useEffect, useState } from "react";
import type { WalletState } from "ulysses-off-chain";
import { formatAda, formatCountdown } from "../lib/format";
import { SplitFlapCounter } from "./SplitFlapCounter";

const SEGMENTS = 10;

export function AllowanceCard({ wallet, jam }: { wallet: WalletState | null; jam?: boolean }) {
  const [, forceTick] = useState(0);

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
  const remaining = spentThisPeriod >= cap ? 0n : cap - spentThisPeriod;
  const usedRatio = cap === 0n ? 0 : Number(spentThisPeriod) / Number(cap);
  const filledSegments = Math.min(SEGMENTS, Math.round(usedRatio * SEGMENTS));
  const danger = usedRatio >= 0.95;

  // Fixed-width "N tADA" padded so the split-flap's cell count doesn't jump.
  const remainingAda = (remaining / 1_000_000n).toString().padStart(4, " ");

  return (
    <div className="card allowance-card">
      <h3>Le queda hoy</h3>
      <SplitFlapCounter value={remainingAda} jam={jam} />
      <span className="muted small">tADA</span>
      <div className="segmented-bar" role="progressbar" aria-valuemin={0} aria-valuemax={SEGMENTS} aria-valuenow={filledSegments}>
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <span
            key={i}
            className={`segmented-bar-seg${i < filledSegments ? (danger ? " segmented-bar-seg-danger" : " segmented-bar-seg-filled") : ""}`}
          />
        ))}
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
      </dl>
      <p className="muted small">Se renueva en {formatCountdown(periodEnd)} (00:00 UTC)</p>
      {wallet.frozen && <p className="notice notice-warn">La wallet está congelada.</p>}
    </div>
  );
}
