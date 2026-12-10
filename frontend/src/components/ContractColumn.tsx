import type { UlyssesFailure, WalletState } from "ulysses-off-chain";
import type { DeploymentRecord } from "../ulysses/deployment";
import { CLAUSES } from "../lib/clauses";
import { shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";
import { AllowanceCard } from "./AllowanceCard";
import { CloseWalletControl } from "./CloseWalletControl";
import { AttackerPanel, type AttackKind } from "./AttackerPanel";

const CARDANOSCAN_PREPROD_ADDRESS = "https://preprod.cardanoscan.io/address/";

export function ContractColumn({
  record,
  wallet,
  activeClause,
  shake,
  jam,
  canAdminister,
  onOpenSettings,
  onClose,
  onAttack,
  attackBusy,
}: {
  record: DeploymentRecord;
  wallet: WalletState | null;
  activeClause: UlyssesFailure | null;
  shake: boolean;
  jam: boolean;
  canAdminister: boolean;
  onOpenSettings: () => void;
  onClose: () => void | Promise<void>;
  onAttack: (kind: AttackKind) => void;
  attackBusy?: boolean;
}) {
  const scriptHash = typeof record.scripts.walletPolicy === "string" ? record.scripts.walletPolicy : null;
  const scriptAddress = typeof record.scripts.walletAddress === "string" ? record.scripts.walletAddress : null;

  return (
    <section className="column contract-column" data-column="contrato">
      <header className="column-header">
        <h2>Contrato</h2>
        <button className="btn btn-small" onClick={onOpenSettings} aria-label="Ajustes del contrato">
          Ajustes
        </button>
      </header>

      {scriptHash && scriptAddress && (
        <a className="muted small mono" href={`${CARDANOSCAN_PREPROD_ADDRESS}${scriptAddress}`} target="_blank" rel="noreferrer">
          script {shortAddress(scriptHash)} ↗
        </a>
      )}

      <AllowanceCard wallet={wallet} jam={jam} />

      <ul className="clause-list">
        {CLAUSES.map((c) => {
          const isActive = activeClause === c.clause;
          return (
            <li
              key={c.clause}
              data-clause={c.clause}
              className={`clause-item ${isActive ? "clause-active" : ""} ${isActive && shake ? "clause-shake" : ""}`}
            >
              <span className="clause-number">§{c.number}</span>
              <div>
                <div className="clause-title">{c.title}</div>
                <div className="muted small">{c.description}</div>
              </div>
            </li>
          );
        })}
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

      {canAdminister && <CloseWalletControl onClose={onClose} />}

      <AttackerPanel disabled={!canAdminister} busy={attackBusy} onAttack={onAttack} />
    </section>
  );
}
