import type { RejectionClause } from "../leash/types";
import type { WalletState } from "../leash/types";
import { CLAUSES } from "../lib/clauses";
import { shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";
import { FreezeToggle } from "./FreezeToggle";

export function ContractColumn({
  wallet,
  activeClause,
  canAdminister,
  onToggleFreeze,
  onOpenSettings,
}: {
  wallet: WalletState | null;
  activeClause: RejectionClause | null;
  canAdminister: boolean;
  onToggleFreeze: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <section className="column contract-column">
      <header className="column-header">
        <h2>Contrato</h2>
        <button className="btn btn-small" onClick={onOpenSettings} aria-label="Ajustes del contrato">
          Ajustes
        </button>
      </header>

      {wallet && (
        <div className="row-between">
          <FreezeToggle
            frozen={wallet.frozen}
            canToggle={canAdminister}
            onToggle={onToggleFreeze}
          />
        </div>
      )}

      <ul className="clause-list">
        {CLAUSES.map((c) => (
          <li
            key={c.clause}
            className={`clause-item ${activeClause === c.clause ? "clause-active" : ""}`}
          >
            <span className="clause-number">§{c.number}</span>
            <div>
              <div className="clause-title">{c.title}</div>
              <div className="muted small">{c.description}</div>
            </div>
          </li>
        ))}
      </ul>

      {wallet && (
        <div className="merchants">
          <h3>Comercios permitidos</h3>
          {wallet.merchants.length === 0 ? (
            <p className="muted small">Todavía no hay comercios agregados.</p>
          ) : (
            <ul className="merchant-list">
              {wallet.merchants.map((m) => {
                const meta = getMerchantMeta(m);
                return (
                  <li key={m} className="merchant-item">
                    <span>{meta?.name ?? shortAddress(m)}</span>
                    <span className="muted small">
                      {meta ? `${meta.category} · ${shortAddress(m)}` : shortAddress(m)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
