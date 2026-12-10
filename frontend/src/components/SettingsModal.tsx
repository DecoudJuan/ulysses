import { useEffect, useState } from "react";
import type { BrowserWallet } from "@meshsdk/core";
import { activeRules, buildUpdateRules, UlyssesError, readWallet, type UlyssesContext, type Rule, type WalletState } from "ulysses-off-chain";
import type { DeploymentRecord } from "../ulysses/deployment";
import { withAddedMerchant, withCap } from "../ulysses/rules";
import { validateMerchantAddress, validateDisplayName, escapeForDisplay } from "../lib/address";
import { getMerchantMeta, setMerchantMeta } from "../lib/merchantMeta";
import { formatAda, shortAddress } from "../lib/format";
import { CLAUSES } from "../lib/clauses";

type Tab = "cap" | "clauses";

export function SettingsModal({
  ulyssesCtx,
  record,
  wallet,
  ownerKeyHash,
  laceWallet,
  onWalletChange,
  onClose,
}: {
  ulyssesCtx: UlyssesContext;
  record: DeploymentRecord;
  wallet: WalletState | null;
  ownerKeyHash: string | null;
  laceWallet: BrowserWallet | null;
  onWalletChange: (wallet: WalletState) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("cap");
  const [currentRules, setCurrentRules] = useState<Rule[] | null>(null);
  const [pendingCapAda, setPendingCapAda] = useState<number | null>(null);
  const [pendingMerchants, setPendingMerchants] = useState<{ address: string; name: string }[]>([]);
  const [addrDraft, setAddrDraft] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [addrError, setAddrError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    activeRules(ulyssesCtx)
      .then(setCurrentRules)
      .catch((err) => setLoadError(err instanceof Error ? err.message : "No se pudieron leer las reglas activas."));
  }, [ulyssesCtx]);

  if (!wallet) return null;

  const hasPending = pendingCapAda !== null || pendingMerchants.length > 0;
  const currentCapAda = wallet.cap ? Number(wallet.cap.lovelace / 1_000_000n) : null;

  function addMerchant() {
    const result = validateMerchantAddress(addrDraft, {
      // The agent's own address isn't in the deployment record (only its
      // key hash is) — buildPay's own self-pay check (§3) still blocks it
      // on the real path if someone adds it here anyway.
      excludedAddresses: [record.scripts.walletAddress as string, record.roles.recoveryAddress ?? ""],
      existingMerchants: [...(wallet?.merchants ?? []), ...pendingMerchants.map((m) => m.address)],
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
    if (!laceWallet || !ownerKeyHash || !currentRules) return;
    setSigning(true);
    setSignError(null);
    try {
      let to = currentRules;
      if (pendingCapAda !== null) to = withCap(to, pendingCapAda);
      for (const m of pendingMerchants) to = withAddedMerchant(to, m.address);

      const built = await buildUpdateRules(ulyssesCtx, {
        owner: laceWallet,
        ownerKeyHash,
        from: currentRules,
        to,
      });
      await built.sign();
      await built.submit();

      for (const m of pendingMerchants) setMerchantMeta(m.address, { name: m.name, category: "otro" });
      onWalletChange(await readWallet(ulyssesCtx, to));
      setCurrentRules(to);
      setPendingCapAda(null);
      setPendingMerchants([]);
      setReviewing(false);
      onClose();
    } catch (err) {
      setSignError(
        err instanceof UlyssesError ? err.message : err instanceof Error ? err.message : "No se pudo firmar con Lace.",
      );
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

        {loadError && <p className="notice notice-error">{loadError}</p>}

        {tab === "cap" && !reviewing && currentRules && (
          <div className="modal-body">
            <section>
              <h3>Tope por período (una hora)</h3>
              <div className="cap-menu">
                {record.deployment.capMenuAda.map((ada) => {
                  const selected = (pendingCapAda ?? currentCapAda) === ada;
                  const harder = currentCapAda !== null && ada > currentCapAda;
                  return (
                    <button
                      key={ada}
                      className={`btn btn-small ${selected ? "btn-active" : ""}`}
                      onClick={() => setPendingCapAda(ada)}
                    >
                      {ada} tADA {currentCapAda !== null && ada !== currentCapAda && (harder ? "(afloja)" : "(endurece)")}
                    </button>
                  );
                })}
              </div>
            </section>

            <section>
              <h3>Comercios permitidos</h3>
              <ul className="merchant-list">
                {wallet.merchants.map((m) => (
                  <li key={m} className="merchant-item">
                    <span>{getMerchantMeta(m)?.name ?? "Comercio"}</span>
                    <span className="merchant-addr" title={m}>
                      {shortAddress(m)}
                    </span>
                  </li>
                ))}
                {pendingMerchants.map((m) => (
                  <li key={m.address} className="merchant-item merchant-pending">
                    <span>{escapeForDisplay(m.name) || "Comercio nuevo"} (pendiente de firma)</span>
                    <span className="merchant-addr" title={m.address}>
                      {shortAddress(m.address)}
                    </span>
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
              {pendingCapAda !== null && <li>Nuevo tope: {formatAda(BigInt(pendingCapAda) * 1_000_000n)}</li>}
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
