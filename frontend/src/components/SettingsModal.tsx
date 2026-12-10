import { useState } from "react";
import type { BrowserWallet } from "@meshsdk/core";
import { leash } from "../leash";
import type { LeashDeployment, WalletState } from "../leash/types";
import { getChainProvider } from "../leash/provider";
import { signAndSubmitAsOwner } from "../wallet/ownerSign";
import { validateMerchantAddress, validateDisplayName, escapeForDisplay } from "../lib/address";
import { setMerchantMeta } from "../lib/merchantMeta";
import { formatAda, shortAddress } from "../lib/format";
import { CLAUSES } from "../lib/clauses";

const CAP_MENU_ADA = [5n, 10n, 20n, 40n, 80n];

type Tab = "cap" | "clauses";

export function SettingsModal({
  deployment,
  wallet,
  laceWallet,
  onWalletChange,
  onClose,
}: {
  deployment: LeashDeployment;
  wallet: WalletState | null;
  laceWallet: BrowserWallet | null;
  onWalletChange: (wallet: WalletState) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("cap");
  const [pendingCap, setPendingCap] = useState<bigint | null>(null);
  const [pendingMerchants, setPendingMerchants] = useState<{ address: string; name: string }[]>([]);
  const [addrDraft, setAddrDraft] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [addrError, setAddrError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  if (!wallet) return null;

  const hasPending = pendingCap !== null || pendingMerchants.length > 0;

  function addMerchant() {
    const result = validateMerchantAddress(addrDraft, {
      // The agent's own address isn't in LeashDeployment (only its key
      // hash is) — buildPayTx's own self-pay check (§3) still blocks it on
      // the real path if someone adds it here anyway.
      excludedAddresses: [deployment.walletAddress, deployment.recoveryAddress],
      existingMerchants: [...wallet!.merchants, ...pendingMerchants.map((m) => m.address)],
    });
    if (!result.ok) {
      setAddrError(result.reason);
      return;
    }
    const nameResult = validateDisplayName(nameDraft || addrDraft);
    if (!nameResult.ok) {
      setAddrError(nameResult.reason);
      return;
    }
    setPendingMerchants((prev) => [...prev, { address: result.normalized, name: nameResult.normalized }]);
    setAddrDraft("");
    setNameDraft("");
    setAddrError(null);
  }

  async function confirmAndSign() {
    if (!laceWallet) return;
    setSigning(true);
    setSignError(null);
    try {
      const ownerAddress = (await laceWallet.getUsedAddresses())[0] ?? "";
      const unsignedTx = await leash.buildUpdateRulesTx(getChainProvider(), deployment, {
        ownerAddress,
        cap: pendingCap ?? undefined,
        merchants:
          pendingMerchants.length > 0
            ? [...wallet!.merchants, ...pendingMerchants.map((m) => m.address)]
            : undefined,
      });
      await signAndSubmitAsOwner(laceWallet, unsignedTx);
      for (const m of pendingMerchants) setMerchantMeta(m.address, { name: m.name, category: "otro" });
      const fresh = await leash.readWallet(getChainProvider(), deployment, deployment.walletAddress);
      onWalletChange(fresh);
      setPendingCap(null);
      setPendingMerchants([]);
      setReviewing(false);
      onClose();
    } catch (err) {
      setSignError(err instanceof Error ? err.message : "No se pudo firmar con Lace.");
    } finally {
      setSigning(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal">
        <header className="modal-header">
          <h2>Ajustes del contrato</h2>
          <button className="btn btn-link" onClick={onClose}>
            Cerrar
          </button>
        </header>

        <div className="modal-tabs">
          <button className={`btn btn-small ${tab === "cap" ? "btn-active" : ""}`} onClick={() => setTab("cap")}>
            Tope y comercios
          </button>
          <button className={`btn btn-small ${tab === "clauses" ? "btn-active" : ""}`} onClick={() => setTab("clauses")}>
            Cláusulas
          </button>
        </div>

        {tab === "cap" && !reviewing && (
          <div className="modal-body">
            <section>
              <h3>Tope diario</h3>
              <div className="cap-menu">
                {CAP_MENU_ADA.map((ada) => {
                  const lovelace = ada * 1_000_000n;
                  const current = wallet.cap?.lovelace ?? 0n;
                  const selected = (pendingCap ?? current) === lovelace;
                  const harder = lovelace > current;
                  return (
                    <button
                      key={ada.toString()}
                      className={`btn btn-small ${selected ? "btn-active" : ""}`}
                      onClick={() => setPendingCap(lovelace)}
                    >
                      {ada.toString()} tADA {lovelace !== current && (harder ? "(afloja)" : "(endurece)")}
                    </button>
                  );
                })}
              </div>
            </section>

            <section>
              <h3>Comercios permitidos</h3>
              <ul className="merchant-list">
                {wallet.merchants.map((m) => (
                  <li key={m} className="muted small">
                    {shortAddress(m)}
                  </li>
                ))}
                {pendingMerchants.map((m) => (
                  <li key={m.address} className="muted small">
                    {escapeForDisplay(m.name)} ({shortAddress(m.address)}) — sin firmar todavía
                  </li>
                ))}
              </ul>
              <div className="add-merchant-form">
                <input
                  type="text"
                  placeholder="addr_test1…"
                  value={addrDraft}
                  onChange={(e) => setAddrDraft(e.target.value)}
                />
                <input
                  type="text"
                  placeholder="Nombre (opcional)"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                />
                <button className="btn btn-small" onClick={addMerchant}>
                  Agregar
                </button>
              </div>
              {addrError && <p className="notice notice-error small">{addrError}</p>}
            </section>

            <button className="btn btn-primary" disabled={!hasPending} onClick={() => setReviewing(true)}>
              Revisá antes de firmar
            </button>
          </div>
        )}

        {tab === "cap" && reviewing && (
          <div className="modal-body">
            <h3>Revisá antes de firmar</h3>
            <ul>
              {pendingCap !== null && <li>Nuevo tope: {formatAda(pendingCap)}</li>}
              {pendingMerchants.map((m) => (
                <li key={m.address}>
                  Agregar comercio: {escapeForDisplay(m.name)} ({shortAddress(m.address)})
                </li>
              ))}
            </ul>
            {!laceWallet && (
              <p className="notice notice-warn">Conectá Lace como dueño para poder firmar este cambio.</p>
            )}
            {signError && <p className="notice notice-error">{signError}</p>}
            <div className="row-between">
              <button className="btn" onClick={() => setReviewing(false)} disabled={signing}>
                Volver
              </button>
              <button className="btn btn-primary" onClick={confirmAndSign} disabled={!laceWallet || signing}>
                {signing ? "Firmando…" : "Firmar con Lace"}
              </button>
            </div>
          </div>
        )}

        {tab === "clauses" && (
          <div className="modal-body">
            <ul className="clause-list">
              {CLAUSES.map((c) => (
                <li key={c.clause} className="clause-item">
                  <span className="clause-number">§{c.number}</span>
                  <div>
                    <div className="clause-title">{c.title}</div>
                    <div className="muted small">{c.description}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
