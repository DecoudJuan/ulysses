import { useEffect, useState } from "react";
import type { BrowserWallet } from "@meshsdk/core";
import {
  activeRules,
  sendUpdateRules,
  DEFAULT_BIG_PAYMENT_MENU_ADA,
  DEFAULT_PAYMENT_CAP_MENU_ADA,
  readWallet,
  type UlyssesContext,
  type Rule,
  type WalletState,
} from "ulysses-off-chain";
import type { DeploymentRecord } from "../ulysses/deployment";
import {
  withAddedMerchant,
  withApprovalThreshold,
  withCap,
  withMerchantCaps,
  withoutMerchant,
  withPaymentCap,
} from "../ulysses/rules";
import {
  validateMerchantAddress,
  validateDisplayName,
  escapeForDisplay,
} from "../lib/address";
import { getMerchantMeta, setMerchantMeta } from "../lib/merchantMeta";
import { shortAddress } from "../lib/format";
import type { EditSection } from "./ContractCard";
import { CloseWalletControl } from "./CloseWalletControl";
import { ClausesTab, type ClauseToggles } from "./ClausesTab";
import { waitForTxConfirmation } from "../ulysses/waitForTx";
import { hasMerchantList } from "../ulysses/rules";
import { notePendingOwnerTx, settleChain } from "../agent/executeUlyssesTool";
import { setOwnerOp } from "../agent/payGuard";
import {
  adminMessage,
  userMessage,
  UserFacingError,
  withLaceTimeout,
} from "../lib/userMessage";

/** Approval thresholds the factory menu allows (the contract refuses any other). */
function approvalMenu(record: DeploymentRecord): number[] {
  return [
    ...(record.deployment.bigPaymentMenuAda ?? DEFAULT_BIG_PAYMENT_MENU_ADA),
  ].sort((a, b) => a - b);
}

/** Per-payment caps the factory menu allows. */
function paymentCapMenu(record: DeploymentRecord): number[] {
  return [
    ...(record.deployment.paymentCapMenuAda ?? DEFAULT_PAYMENT_CAP_MENU_ADA),
  ].sort((a, b) => a - b);
}

const toAda = (lovelace: bigint) => Number(lovelace / 1_000_000n);

const LAST_MERCHANT =
  "Tiene que quedar al menos un comercio. Para frenar todos los pagos, congelá la wallet.";

type SettingsTab =
  "clausulas" | "topes" | "comercios" | "porComercio" | "wallet";
const TAB_OF: Record<EditSection, SettingsTab> = {
  clauses: "clausulas",
  cap: "topes",
  paymentCap: "topes",
  approval: "topes",
  merchants: "comercios",
  merchantCaps: "porComercio",
};
const TABS: { id: SettingsTab; label: string }[] = [
  { id: "clausulas", label: "Cláusulas" },
  { id: "topes", label: "Topes" },
  { id: "comercios", label: "Comercios" },
  { id: "porComercio", label: "Tope por comercio" },
  { id: "wallet", label: "Wallet" },
];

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
  agentAddress = null,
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
  agentAddress?: string | null;
}) {
  const [currentRules, setCurrentRules] = useState<Rule[] | null>(null);
  const [pendingCapAda, setPendingCapAda] = useState<number | null>(null);
  // undefined = unchanged; null = drop the clause; a number = new threshold.
  const [pendingApproval, setPendingApproval] = useState<
    number | null | undefined
  >(undefined);
  const [pendingPaymentCap, setPendingPaymentCap] = useState<
    number | null | undefined
  >(undefined);
  // null = unchanged; otherwise whole tADA per merchant address, "" = no cap.
  const [pendingMerchantCaps, setPendingMerchantCaps] = useState<Record<
    string,
    string
  > | null>(null);
  const [pendingMerchants, setPendingMerchants] = useState<
    { address: string; name: string }[]
  >([]);
  const [removedMerchants, setRemovedMerchants] = useState<string[]>([]);
  const [addrDraft, setAddrDraft] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [addrError, setAddrError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [phase, setPhase] = useState<"build" | "sign" | "submit" | "confirm">(
    "build",
  );
  const [signError, setSignError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTabRaw] = useState<SettingsTab>(TAB_OF[focus]);
  const [slide, setSlide] = useState<"left" | "right" | "none">("none");
  const setTab = (next: SettingsTab) => {
    const from = TABS.findIndex((t) => t.id === tab);
    const to = TABS.findIndex((t) => t.id === next);
    setSlide(to > from ? "left" : to < from ? "right" : "none");
    setTabRaw(next);
  };

  useEffect(() => {
    activeRules(ulyssesCtx)
      .then(setCurrentRules)
      .catch((err) =>
        setLoadError(
          userMessage(err, {
            fallback: "No se pudieron leer las reglas activas.",
          }),
        ),
      );
  }, [ulyssesCtx]);

  useEffect(() => setTabRaw(TAB_OF[focus]), [focus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && !signing && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, signing]);

  if (!wallet) return null;

  const currentCapAda = wallet.cap
    ? Number(wallet.cap.lovelace / 1_000_000n)
    : null;
  const currentApproval =
    wallet.bigPaymentThreshold !== null
      ? Number(wallet.bigPaymentThreshold / 1_000_000n)
      : null;
  const currentPaymentCap =
    wallet.paymentCap !== null ? toAda(wallet.paymentCap) : null;
  const currentMerchantCaps: Record<string, string> = Object.fromEntries(
    wallet.merchants.map((m) => {
      const c = wallet.merchantCaps.find((x) => x.merchant === m);
      return [m, c ? String(toAda(c.lovelace)) : ""];
    }),
  );
  const ceilingAda = Math.max(...record.deployment.capMenuAda);
  // The values the wallet will have once signed: everything else is checked against these.
  const effCap = pendingCapAda ?? currentCapAda ?? ceilingAda;
  // The factory refuses to swap the period cap once it has spent something this
  // period (otherwise a new cap would restart the count): it opens again when
  // the period renews.
  const capLocked = !!wallet.cap && wallet.cap.spentThisPeriod > 0n;
  const capOpensAt = wallet.cap
    ? new Date(wallet.cap.periodEnd).toLocaleTimeString("es-AR", {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
    : "";
  const effApproval =
    pendingApproval !== undefined ? pendingApproval : currentApproval;
  const effPaymentCap =
    pendingPaymentCap !== undefined ? pendingPaymentCap : currentPaymentCap;
  const merchantCapsDraft = pendingMerchantCaps ?? currentMerchantCaps;
  const merchantCapsInvalid = Object.values(merchantCapsDraft).some(
    (v) =>
      v !== "" &&
      !(Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= effCap),
  );
  const merchantCapsChanged =
    pendingMerchantCaps !== null &&
    wallet.merchants.some(
      (m) => (pendingMerchantCaps[m] ?? "") !== currentMerchantCaps[m],
    );
  const conflicts: string[] = [];
  if (effApproval !== null && effApproval >= effCap)
    conflicts.push(
      `§5 tiene que ser menor que el tope por período (${effCap} tADA): bajalo o quitalo en Topes.`,
    );
  if (effPaymentCap !== null && effPaymentCap > effCap)
    conflicts.push(
      `§8 no puede pasar el tope por período (${effCap} tADA): bajalo o quitalo en Topes.`,
    );
  if (
    effApproval !== null &&
    effPaymentCap !== null &&
    effApproval >= effPaymentCap
  )
    conflicts.push(
      `§5 tiene que ser menor que el tope por pago (${effPaymentCap} tADA): si no, ningún pago llega a pedir tu firma.`,
    );
  if (
    Object.values(merchantCapsDraft).some((v) => v !== "" && Number(v) > effCap)
  )
    conflicts.push(
      `§9 Ningún comercio puede tener un tope mayor al del período (${effCap} tADA).`,
    );
  const hasPending =
    pendingCapAda !== null ||
    pendingApproval !== undefined ||
    pendingPaymentCap !== undefined ||
    merchantCapsChanged ||
    pendingMerchants.length > 0 ||
    removedMerchants.length > 0;

  const anyCap = (caps: Record<string, string>) =>
    Object.values(caps).some((v) => v !== "");
  const currentToggles: ClauseToggles = {
    approval: currentApproval !== null ? "on" : "off",
    paymentCap: currentPaymentCap !== null ? "on" : "off",
    merchantCaps: anyCap(currentMerchantCaps) ? "on" : "off",
  };
  const draftToggles: ClauseToggles = {
    approval:
      pendingApproval === undefined
        ? currentToggles.approval
        : pendingApproval === null
          ? "off"
          : "on",
    paymentCap:
      pendingPaymentCap === undefined
        ? currentToggles.paymentCap
        : pendingPaymentCap === null
          ? "off"
          : "on",
    merchantCaps: anyCap(merchantCapsDraft) ? "on" : "off",
  };
  const pick = (menu: number[], preferred: number) =>
    menu.includes(preferred) ? preferred : menu[0]!;

  function toggleClause(k: keyof ClauseToggles, next: "on" | "off") {
    if (k === "approval") {
      if (next === currentToggles.approval) setPendingApproval(undefined);
      else
        setPendingApproval(
          next === "off" ? null : pick(approvalMenu(record), 10),
        );
    } else if (k === "paymentCap") {
      if (next === currentToggles.paymentCap) setPendingPaymentCap(undefined);
      else
        setPendingPaymentCap(
          next === "off" ? null : pick(paymentCapMenu(record), 20),
        );
    } else {
      if (next === currentToggles.merchantCaps) setPendingMerchantCaps(null);
      else
        setPendingMerchantCaps(
          Object.fromEntries(
            wallet!.merchants.map((m) => [
              m,
              next === "off" ? "" : String(Math.min(10, ceilingAda)),
            ]),
          ),
        );
    }
  }

  function addMerchant() {
    const result = validateMerchantAddress(addrDraft, {
      excludedAddresses: [
        record.scripts.walletAddress as string,
        record.roles.recoveryAddress ?? "",
        agentAddress ?? "",
      ],
      existingMerchants: [
        ...(wallet?.merchants ?? []),
        ...pendingMerchants.map((m) => m.address),
      ],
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
    setPendingMerchants((prev) => [
      ...prev,
      { address: result.normalized, name: nameResult.normalized },
    ]);
    setAddrDraft("");
    setNameDraft("");
    setAddrError(null);
  }

  function toggleRemove(address: string) {
    // An empty list is the freeze rule: the last merchant has to stay.
    const removing = !removedMerchants.includes(address);
    const left =
      wallet!.merchants.filter(
        (m) => m !== address && !removedMerchants.includes(m),
      ).length + pendingMerchants.length;
    if (removing && left === 0) {
      setAddrError(LAST_MERCHANT);
      return;
    }
    setAddrError(null);
    setRemovedMerchants((prev) =>
      prev.includes(address)
        ? prev.filter((a) => a !== address)
        : [...prev, address],
    );
  }

  async function confirmAndSign() {
    if (!laceWallet || !ownerKeyHash || !currentRules) return;
    setSigning(true);
    setOwnerOp("cambiando las reglas de");
    setSignError(null);
    try {
      let to = currentRules;
      if (pendingCapAda !== null) to = withCap(to, pendingCapAda);
      if (pendingApproval !== undefined)
        to = withApprovalThreshold(to, pendingApproval);
      if (pendingPaymentCap !== undefined)
        to = withPaymentCap(to, pendingPaymentCap);
      if (merchantCapsChanged && pendingMerchantCaps)
        to = withMerchantCaps(
          to,
          wallet!.merchants.flatMap((m) =>
            pendingMerchantCaps[m]
              ? [{ merchant: m, ada: Number(pendingMerchantCaps[m]) }]
              : [],
          ),
        );
      for (const m of removedMerchants) to = withoutMerchant(to, m);
      for (const m of pendingMerchants) to = withAddedMerchant(to, m.address);
      if (!hasMerchantList(to)) throw new UserFacingError(LAST_MERCHANT);

      // Retries once with a re-registration if a rule credential was registered beforehand.
      setPhase("build");
      // A payment of the agent still in flight would leave this change built
      // on a spent UTxO: wait for it first.
      await settleChain({ ulyssesCtx });
      let txHash = "";
      await sendUpdateRules(
        ulyssesCtx,
        { owner: laceWallet, ownerKeyHash, from: currentRules, to },
        async (built) => {
          setPhase("sign");
          // Lace sometimes opens its window behind the browser, or not at all
          // until the extension is clicked: give up after a while instead of
          // spinning forever.
          await withLaceTimeout(built.sign());
          setPhase("submit");
          await built.submit();
          txHash = built.txHash;
        },
      );
      if (txHash) {
        setPhase("confirm");
        const confirmed = await waitForTxConfirmation(
          ulyssesCtx.provider,
          txHash,
          120_000,
        );
        if (!confirmed) {
          notePendingOwnerTx(txHash);
          for (const m of pendingMerchants)
            setMerchantMeta(m.address, { name: m.name, category: "otro" });
          setSignError(
            `La red todavía no confirmó el cambio (tx ${txHash.slice(0, 12)}…). Puede tardar: revisalo en unos minutos.`,
          );
          return;
        }
      }

      for (const m of pendingMerchants)
        setMerchantMeta(m.address, { name: m.name, category: "otro" });
      onWalletChange(await readWallet(ulyssesCtx, to));
      onClose();
    } catch (err) {
      console.error(err);
      // The library labels any builder failure "admin": the cap text only
      // when the cap was really being changed while locked.
      setSignError(
        adminMessage(err, {
          capChangeWhileLocked: pendingCapAda !== null && capLocked,
        }),
      );
    } finally {
      setSigning(false);
      setOwnerOp(null);
    }
  }

  const changes: string[] = [];
  if (pendingCapAda !== null)
    changes.push(
      `§1 Tope: de ${currentCapAda ?? "sin tope"} a ${pendingCapAda} tADA por período`,
    );
  if (pendingApproval !== undefined)
    changes.push(
      pendingApproval === null
        ? "§5 Quitar la aprobación de pagos grandes"
        : `§5 Aprobación: pagos de más de ${pendingApproval} tADA esperan tu firma`,
    );
  if (pendingPaymentCap !== undefined)
    changes.push(
      pendingPaymentCap === null
        ? "§8 Quitar el tope por pago"
        : `§8 Ningún pago de más de ${pendingPaymentCap} tADA`,
    );
  if (merchantCapsChanged && pendingMerchantCaps)
    for (const m of wallet.merchants)
      if ((pendingMerchantCaps[m] ?? "") !== currentMerchantCaps[m])
        changes.push(
          `§9 ${getMerchantMeta(m)?.name ?? shortAddress(m)}: ${pendingMerchantCaps[m] ? `hasta ${pendingMerchantCaps[m]} tADA por período` : "sin tope propio"}`,
        );
  for (const m of removedMerchants)
    changes.push(`§2 Quitar ${getMerchantMeta(m)?.name ?? shortAddress(m)}`);
  for (const m of pendingMerchants)
    changes.push(
      `§2 Agregar ${escapeForDisplay(m.name)} (${shortAddress(m.address)})`,
    );

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && !signing && onClose()}
    >
      <div
        className="modal glass in"
        role="dialog"
        aria-modal="true"
        aria-label="Ajustes del contrato"
      >
        <header className="modal-header">
          <div>
            <h2>Ajustes del contrato</h2>
            <span className="modal-sub">
              Cada cambio se firma con tu Lace y queda en la cadena.
            </span>
          </div>
          <button
            className="btn btn-small"
            onClick={onClose}
            disabled={signing}
          >
            Cerrar
          </button>
        </header>

        {loadError && <p className="notice notice-error">{loadError}</p>}

        {!reviewing && currentRules && (
          <div
            className="settings-tabs"
            role="tablist"
            aria-label="Secciones del contrato"
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                className={`settings-tab${tab === t.id ? " is-on" : ""}${t.id === "wallet" ? " is-danger" : ""}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {!reviewing && currentRules && (
          <div className="modal-body" role="tabpanel">
            <div key={tab} className={`tab-pane slide-${slide}`}>
              {tab === "clausulas" && (
                <ClausesTab
                  current={currentToggles}
                  draft={draftToggles}
                  onToggle={toggleClause}
                  onGoTo={setTab}
                />
              )}
              {tab === "topes" && (
                <>
                  <section
                    id="settings-cap"
                    className={focus === "cap" ? "is-focus" : undefined}
                  >
                    <h3>§1 Tope por período (una hora)</h3>
                    <p className="setting-help">
                      Lo máximo que el agente puede gastar por período. El techo
                      de fábrica no se puede pasar.
                    </p>
                    {capLocked && (
                      <p className="notice notice-warn small">
                        El tope se puede cambiar cuando el agente no gastó nada
                        en el período, para que un tope nuevo no reinicie la
                        cuenta. En este ya gastó{" "}
                        {toAda(wallet.cap!.spentThisPeriod)} tADA: se habilita a
                        las {capOpensAt}. Si necesitás frenarlo ya, congelá la
                        wallet.
                      </p>
                    )}
                    <div className="choice-grid">
                      {record.deployment.capMenuAda.map((ada) => {
                        const selected =
                          (pendingCapAda ?? currentCapAda) === ada;
                        const tag =
                          currentCapAda === null || ada === currentCapAda
                            ? "actual"
                            : ada > currentCapAda
                              ? "afloja"
                              : "endurece";
                        return (
                          <button
                            key={ada}
                            role="radio"
                            aria-checked={selected}
                            className={`choice${selected ? " is-selected" : ""}`}
                            disabled={capLocked && ada !== currentCapAda}
                            onClick={() =>
                              setPendingCapAda(
                                ada === currentCapAda ? null : ada,
                              )
                            }
                          >
                            <span className="choice-value num">{ada}</span>
                            <span className={`choice-tag tag-${tag}`}>
                              {tag}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section
                    id="settings-paymentCap"
                    className={focus === "paymentCap" ? "is-focus" : undefined}
                  >
                    <h3>§8 Tope por pago</h3>
                    <p className="setting-help">
                      Ningún pago solo puede mover más que esto, aunque quede
                      tope en el período.
                    </p>
                    <div className="choice-grid">
                      {[
                        ...paymentCapMenu(record).map(
                          (a) => a as number | null,
                        ),
                        null,
                      ].map((ada) => {
                        const effective =
                          pendingPaymentCap !== undefined
                            ? pendingPaymentCap
                            : currentPaymentCap;
                        const selected = effective === ada;
                        return (
                          <button
                            key={ada ?? "none"}
                            role="radio"
                            aria-checked={selected}
                            className={`choice${selected ? " is-selected" : ""}`}
                            disabled={ada !== null && !selected && ada > effCap}
                            title={
                              ada !== null && ada > effCap
                                ? `No puede pasar el tope por período (${effCap} tADA)`
                                : undefined
                            }
                            onClick={() =>
                              setPendingPaymentCap(
                                ada === currentPaymentCap ? undefined : ada,
                              )
                            }
                          >
                            <span className="choice-value num">
                              {ada === null ? "Sin" : ada}
                            </span>
                            <span className="choice-tag">
                              {ada === currentPaymentCap
                                ? "actual"
                                : ada === null
                                  ? "sin tope"
                                  : "tADA"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section
                    id="settings-approval"
                    className={focus === "approval" ? "is-focus" : undefined}
                  >
                    <h3>§5 Pagos grandes con tu firma</h3>
                    <p className="setting-help">
                      Un pago de más de este monto espera que lo apruebes con
                      Lace.
                    </p>
                    <div className="choice-grid">
                      {[
                        ...approvalMenu(record).map((a) => a as number | null),
                        null,
                      ].map((ada) => {
                        const effective =
                          pendingApproval !== undefined
                            ? pendingApproval
                            : currentApproval;
                        const selected = effective === ada;
                        return (
                          <button
                            key={ada ?? "none"}
                            role="radio"
                            aria-checked={selected}
                            className={`choice${selected ? " is-selected" : ""}`}
                            disabled={
                              ada !== null &&
                              !selected &&
                              (ada >= effCap ||
                                (effPaymentCap !== null &&
                                  ada >= effPaymentCap))
                            }
                            title={
                              ada !== null && ada >= effCap
                                ? `Tiene que ser menor que el tope por período (${effCap} tADA)`
                                : undefined
                            }
                            onClick={() =>
                              setPendingApproval(
                                ada === currentApproval ? undefined : ada,
                              )
                            }
                          >
                            <span className="choice-value num">
                              {ada === null ? "Sin" : `> ${ada}`}
                            </span>
                            <span className="choice-tag">
                              {ada === currentApproval
                                ? "actual"
                                : ada === null
                                  ? "sin aprobación"
                                  : "tADA"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </>
              )}
              {tab === "comercios" && (
                <section
                  id="settings-merchants"
                  className={focus === "merchants" ? "is-focus" : undefined}
                >
                  <h3>§2 Comercios permitidos</h3>
                  <ul className="merchant-list">
                    {wallet.merchants.map((m) => {
                      const removing = removedMerchants.includes(m);
                      return (
                        <li
                          key={m}
                          className={`merchant-item${removing ? " is-removing" : ""}`}
                        >
                          <span className="merchant-name">
                            {getMerchantMeta(m)?.name ?? "Comercio"}
                          </span>
                          <span className="merchant-addr" title={m}>
                            {shortAddress(m)}
                          </span>
                          <button
                            className="btn-ghost"
                            onClick={() => toggleRemove(m)}
                          >
                            {removing ? "Dejar" : "Quitar"}
                          </button>
                        </li>
                      );
                    })}
                    {pendingMerchants.map((m) => (
                      <li
                        key={m.address}
                        className="merchant-item merchant-pending"
                      >
                        <span className="merchant-name">
                          {escapeForDisplay(m.name) || "Comercio nuevo"}
                        </span>
                        <span className="merchant-addr" title={m.address}>
                          {shortAddress(m.address)}
                        </span>
                        <button
                          className="btn-ghost"
                          onClick={() =>
                            setPendingMerchants((p) =>
                              p.filter((x) => x.address !== m.address),
                            )
                          }
                        >
                          Deshacer
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="add-merchant-form">
                    <input
                      type="text"
                      placeholder="Dirección addr_test1…"
                      aria-label="Dirección del comercio"
                      value={addrDraft}
                      onChange={(e) => setAddrDraft(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Nombre"
                      aria-label="Nombre del comercio"
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                    />
                    <button
                      className="btn btn-small"
                      onClick={addMerchant}
                      disabled={!addrDraft.trim()}
                    >
                      Agregar
                    </button>
                  </div>
                  {addrError && (
                    <p className="notice notice-error small">{addrError}</p>
                  )}
                </section>
              )}
              {tab === "porComercio" && (
                <section
                  id="settings-merchantCaps"
                  className={focus === "merchantCaps" ? "is-focus" : undefined}
                >
                  <h3>§9 Tope por comercio</h3>
                  {pendingMerchants.length > 0 && (
                    <p className="setting-help">
                      Los comercios que estás agregando aparecen acá después de
                      firmar; hasta entonces les rige el tope general.
                    </p>
                  )}
                  <p className="setting-help">
                    Lo máximo que cada comercio puede cobrar por período, en
                    tADA enteros (hasta {ceilingAda}). Vacío: sin tope propio,
                    sólo el general.
                  </p>
                  <ul className="merchant-list">
                    {wallet.merchants.map((m) => (
                      <li key={m} className="merchant-item merchant-cap-row">
                        <label className="merchant-name" htmlFor={`mcap-${m}`}>
                          {getMerchantMeta(m)?.name ?? shortAddress(m)}
                        </label>
                        <input
                          id={`mcap-${m}`}
                          className="num"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={ceilingAda}
                          step={1}
                          placeholder="sin tope"
                          value={merchantCapsDraft[m] ?? ""}
                          onChange={(e) =>
                            setPendingMerchantCaps({
                              ...merchantCapsDraft,
                              [m]: e.target.value.trim(),
                            })
                          }
                        />
                        <span className="merchant-addr">tADA</span>
                      </li>
                    ))}
                  </ul>
                  {merchantCapsInvalid && (
                    <p className="notice notice-error small">
                      Cada tope tiene que ser un número entero entre 1 y{" "}
                      {ceilingAda}.
                    </p>
                  )}
                </section>
              )}
              {tab === "wallet" && (
                <section className="danger-zone">
                  <h3>Cerrar la wallet</h3>
                  <p className="setting-help">
                    Manda todo el saldo a la dirección de recuperación que se
                    fijó al crear la wallet. No se puede deshacer.
                  </p>
                  {laceWallet ? (
                    <CloseWalletControl onClose={onCloseWallet} />
                  ) : (
                    <p className="setting-help">
                      Conectá Lace como dueño para poder cerrarla.
                    </p>
                  )}
                </section>
              )}
            </div>

            {conflicts.length > 0 && (
              <div className="notice notice-warn conflicts">
                {conflicts.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
            )}
            <div className="modal-foot">
              <span className="setting-help">
                {hasPending
                  ? `${changes.length} cambio${changes.length === 1 ? "" : "s"} sin firmar`
                  : "Sin cambios"}
              </span>
              <button
                className="btn btn-primary"
                disabled={
                  !hasPending || merchantCapsInvalid || conflicts.length > 0
                }
                onClick={() => setReviewing(true)}
              >
                Revisar y firmar
              </button>
            </div>
          </div>
        )}

        {reviewing && (
          <div className="modal-body">
            <h3>Revisá antes de firmar</h3>
            <ul className="review-list">
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            {!laceWallet && (
              <p className="notice notice-warn">
                Conectá Lace como dueño para poder firmar este cambio.
              </p>
            )}
            {signing && phase === "sign" && (
              <p className="setting-help">
                Lace abrió una ventana para firmar. Si no la ves, tocá el ícono
                de Lace en la barra del navegador.
              </p>
            )}
            {signError && <p className="notice notice-error">{signError}</p>}
            <div className="modal-foot">
              <button
                className="btn"
                onClick={() => setReviewing(false)}
                disabled={signing}
              >
                Volver
              </button>
              <button
                className="btn btn-primary"
                onClick={confirmAndSign}
                disabled={!laceWallet || signing}
              >
                {signing
                  ? {
                      build: "Armando el cambio…",
                      sign: "Firmá en Lace…",
                      submit: "Enviando…",
                      confirm: "Esperando la red…",
                    }[phase]
                  : "Firmar con Lace"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
