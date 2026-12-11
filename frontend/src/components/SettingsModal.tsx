import { useEffect, useState } from "react";
import type { BrowserWallet } from "@meshsdk/core";
import { activeRules, buildUpdateRules, UlyssesError, readWallet, type UlyssesContext, type Rule, type WalletState } from "ulysses-off-chain";
import type { DeploymentRecord } from "../ulysses/deployment";
import { withAddedMerchant, withApprovalThreshold, withCap, withoutMerchant } from "../ulysses/rules";
import { validateMerchantAddress, validateDisplayName, escapeForDisplay } from "../lib/address";
import { getMerchantMeta, setMerchantMeta } from "../lib/merchantMeta";
import { shortAddress } from "../lib/format";
import type { EditSection } from "./RulesPane";
import { CloseWalletControl } from "./CloseWalletControl";

type Tab = "rules" | "danger";

/** Approval thresholds the factory menu allows (the contract refuses any other). */
function approvalMenu(record: DeploymentRecord): number[] {
  const menu = record.scripts.ruleMenu as { ada?: number }[] | undefined;
  return (menu ?? []).flatMap((m) => (typeof m.ada === "number" ? [m.ada] : [])).sort((a, b) => a - b);
}

export function SettingsModal({
  ulyssesCtx,
  record,
  wallet,
  ownerKeyHash,
  laceWallet,
  focus,
  onWalletChange,
  onCloseWallet,
  onClose,
}: {
  ulyssesCtx: UlyssesContext;
  record: DeploymentRecord;
  wallet: WalletState | null;
  ownerKeyHash: string | null;
  laceWallet: BrowserWallet | null;
  focus: EditSection;
  onWalletChange: (wallet: WalletState) => void;
  onCloseWallet: () => void | Promise<void>;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("rules");
  const [currentRules, setCurrentRules] = useState<Rule[] | null>(null);
  const [pendingCapAda, setPendingCapAda] = useState<number | null>(null);
  // undefined = unchanged; null = drop the clause; a number = new threshold.
  const [pendingApproval, setPendingApproval] = useState<number | null | undefined>(undefined);
  const [pendingMerchants, setPendingMerchants] = useState<{ address: string; name: string }[]>([]);
  const [removedMerchants, setRemovedMerchants] = useState<string[]>([]);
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

  useEffect(() => {
    document.getElementById(`settings-${focus}`)?.scrollIntoView({ block: "nearest" });
  }, [focus, currentRules]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !signing && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, signing]);

  if (!wallet) return null;

  const currentCapAda = wallet.cap ? Number(wallet.cap.lovelace / 1_000_000n) : null;
  const currentApproval = wallet.bigPaymentThreshold !== null ? Number(wallet.bigPaymentThreshold / 1_000_000n) : null;
  const hasPending =
    pendingCapAda !== null || pendingApproval !== undefined || pendingMerchants.length > 0 || removedMerchants.length > 0;

  function addMerchant() {
    const result = validateMerchantAddress(addrDraft, {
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

  function toggleRemove(address: string) {
    setRemovedMerchants((prev) => (prev.includes(address) ? prev.filter((a) => a !== address) : [...prev, address]));
  }

  async function confirmAndSign() {
    if (!laceWallet || !ownerKeyHash || !currentRules) return;
    setSigning(true);
    setSignError(null);
    try {
      let to = currentRules;
      if (pendingCapAda !== null) to = withCap(to, pendingCapAda);
      if (pendingApproval !== undefined) to = withApprovalThreshold(to, pendingApproval);
      for (const m of removedMerchants) to = withoutMerchant(to, m);
      for (const m of pendingMerchants) to = withAddedMerchant(to, m.address);

      const built = await buildUpdateRules(ulyssesCtx, { owner: laceWallet, ownerKeyHash, from: currentRules, to });
      await built.sign();
      await built.submit();

      for (const m of pendingMerchants) setMerchantMeta(m.address, { name: m.name, category: "otro" });
      onWalletChange(await readWallet(ulyssesCtx, to));
      onClose();
    } catch (err) {
      setSignError(
        err instanceof UlyssesError ? err.message : err instanceof Error ? err.message : "No se pudo firmar con Lace.",
      );
    } finally {
      setSigning(false);
    }
  }

  const changes: string[] = [];
  if (pendingCapAda !== null) changes.push(`§1 Tope: de ${currentCapAda ?? "sin tope"} a ${pendingCapAda} tADA por período`);
  if (pendingApproval !== undefined)
    changes.push(
      pendingApproval === null
        ? "§5 Quitar la aprobación de pagos grandes"
        : `§5 Aprobación: pagos de más de ${pendingApproval} tADA esperan tu firma`,
    );
  for (const m of removedMerchants) changes.push(`§2 Quitar ${getMerchantMeta(m)?.name ?? shortAddress(m)}`);
  for (const m of pendingMerchants) changes.push(`§2 Agregar ${escapeForDisplay(m.name)} (${shortAddress(m.address)})`);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !signing && onClose()}>
      <div className="modal glass in" role="dialog" aria-modal="true" aria-label="Ajustes del contrato">
        <header className="modal-header">
          <div>
            <h2>Ajustes del contrato</h2>
            <span className="modal-sub">Cada cambio se firma con tu Lace y queda en la cadena.</span>
          </div>
          <button className="btn btn-small" onClick={onClose} disabled={signing}>
            Cerrar
          </button>
        </header>

        <div className="modal-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "rules"} className={`btn btn-small ${tab === "rules" ? "btn-active" : ""}`} onClick={() => setTab("rules")}>
            Cláusulas
          </button>
          <button role="tab" aria-selected={tab === "danger"} className={`btn btn-small ${tab === "danger" ? "btn-active" : ""}`} onClick={() => setTab("danger")}>
            Cerrar la wallet
          </button>
        </div>

        {loadError && <p className="notice notice-error">{loadError}</p>}

        {tab === "rules" && !reviewing && currentRules && (
          <div className="modal-body">
            <section id="settings-cap" className={focus === "cap" ? "is-focus" : undefined}>
              <h3>§1 Tope por período (una hora)</h3>
              <p className="setting-help">Lo máximo que el agente puede gastar por período. El techo de fábrica no se puede pasar.</p>
              <div className="choice-grid">
                {record.deployment.capMenuAda.map((ada) => {
                  const selected = (pendingCapAda ?? currentCapAda) === ada;
                  const tag =
                    currentCapAda === null || ada === currentCapAda ? "actual" : ada > currentCapAda ? "afloja" : "endurece";
                  return (
                    <button
                      key={ada}
                      role="radio"
                      aria-checked={selected}
                      className={`choice${selected ? " is-selected" : ""}`}
                      onClick={() => setPendingCapAda(ada === currentCapAda ? null : ada)}
                    >
                      <span className="choice-value num">{ada}</span>
                      <span className={`choice-tag tag-${tag}`}>{tag}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section id="settings-approval" className={focus === "approval" ? "is-focus" : undefined}>
              <h3>§5 Pagos grandes con tu firma</h3>
              <p className="setting-help">Un pago de más de este monto espera que lo apruebes con Lace.</p>
              <div className="choice-grid">
                {[...approvalMenu(record).map((a) => a as number | null), null].map((ada) => {
                  const effective = pendingApproval !== undefined ? pendingApproval : currentApproval;
                  const selected = effective === ada;
                  return (
                    <button
                      key={ada ?? "none"}
                      role="radio"
                      aria-checked={selected}
                      className={`choice${selected ? " is-selected" : ""}`}
                      onClick={() => setPendingApproval(ada === currentApproval ? undefined : ada)}
                    >
                      <span className="choice-value num">{ada === null ? "Sin" : `> ${ada}`}</span>
                      <span className="choice-tag">{ada === currentApproval ? "actual" : ada === null ? "sin aprobación" : "tADA"}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section id="settings-merchants" className={focus === "merchants" ? "is-focus" : undefined}>
              <h3>§2 Comercios permitidos</h3>
              <ul className="merchant-list">
                {wallet.merchants.map((m) => {
                  const removing = removedMerchants.includes(m);
                  return (
                    <li key={m} className={`merchant-item${removing ? " is-removing" : ""}`}>
                      <span className="merchant-name">{getMerchantMeta(m)?.name ?? "Comercio"}</span>
                      <span className="merchant-addr" title={m}>
                        {shortAddress(m)}
                      </span>
                      <button className="btn-ghost" onClick={() => toggleRemove(m)}>
                        {removing ? "Dejar" : "Quitar"}
                      </button>
                    </li>
                  );
                })}
                {pendingMerchants.map((m) => (
                  <li key={m.address} className="merchant-item merchant-pending">
                    <span className="merchant-name">{escapeForDisplay(m.name) || "Comercio nuevo"}</span>
                    <span className="merchant-addr" title={m.address}>
                      {shortAddress(m.address)}
                    </span>
                    <button className="btn-ghost" onClick={() => setPendingMerchants((p) => p.filter((x) => x.address !== m.address))}>
                      Deshacer
                    </button>
                  </li>
                ))}
              </ul>
              <div className="add-merchant-form">
                <input type="text" placeholder="Dirección addr_test1…" aria-label="Dirección del comercio" value={addrDraft} onChange={(e) => setAddrDraft(e.target.value)} />
                <input type="text" placeholder="Nombre" aria-label="Nombre del comercio" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} />
                <button className="btn btn-small" onClick={addMerchant} disabled={!addrDraft.trim()}>
                  Agregar
                </button>
              </div>
              {addrError && <p className="notice notice-error small">{addrError}</p>}
            </section>

            <div className="modal-foot">
              <span className="setting-help">{hasPending ? `${changes.length} cambio${changes.length === 1 ? "" : "s"} sin firmar` : "Sin cambios"}</span>
              <button className="btn btn-primary" disabled={!hasPending} onClick={() => setReviewing(true)}>
                Revisar y firmar
              </button>
            </div>
          </div>
        )}

        {tab === "rules" && reviewing && (
          <div className="modal-body">
            <h3>Revisá antes de firmar</h3>
            <ul className="review-list">
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            {!laceWallet && <p className="notice notice-warn">Conectá Lace como dueño para poder firmar este cambio.</p>}
            {signError && <p className="notice notice-error">{signError}</p>}
            <div className="modal-foot">
              <button className="btn" onClick={() => setReviewing(false)} disabled={signing}>
                Volver
              </button>
              <button className="btn btn-primary" onClick={confirmAndSign} disabled={!laceWallet || signing}>
                {signing ? "Firmando…" : "Firmar con Lace"}
              </button>
            </div>
          </div>
        )}

        {tab === "danger" && (
          <div className="modal-body">
            <p className="setting-help">
              Cerrar manda todo el saldo a la dirección de recuperación que se fijó al crear la wallet. No se puede deshacer.
            </p>
            {laceWallet ? (
              <CloseWalletControl onClose={onCloseWallet} />
            ) : (
              <p className="notice notice-warn">Conectá Lace como dueño para poder cerrar la wallet.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
