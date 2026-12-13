import { useEffect, useRef, useState, type ReactNode } from "react";
import { sameRules } from "../lib/sameRules";
import type { BrowserWallet } from "@meshsdk/core";
import {
  activeRules,
  sendUpdateRules,
  DEFAULT_BIG_PAYMENT_MENU_ADA,
  DEFAULT_PAYMENT_CAP_MENU_ADA,
  DEFAULT_HOURS_MENU,
  DEFAULT_PAYMENT_COUNT_MENU,
  type HoursWindow,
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
  withExpiry,
  withHours,
  withMerchantCaps,
  withoutMerchant,
  withPaymentCap,
  withPaymentCount,
} from "../ulysses/rules";
import { hoursAr } from "../lib/clauses";
import {
  validateMerchantAddress,
  validateDisplayName,
  escapeForDisplay,
} from "../lib/address";
import { getMerchantMeta, setMerchantMeta } from "../lib/merchantMeta";
import { shortAddress } from "../lib/format";
import { useScrollFade } from "../lib/useScrollFade";
import { CopyButton } from "./panel/CopyButton";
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

/** Daily payment windows the factory menu allows (UTC hours). */
function hoursMenu(record: DeploymentRecord): HoursWindow[] {
  return record.deployment.hoursMenu ?? DEFAULT_HOURS_MENU;
}

/** Payments per period the factory menu allows. */
function paymentCountMenu(record: DeploymentRecord): number[] {
  return [
    ...(record.deployment.paymentCountMenu ?? DEFAULT_PAYMENT_COUNT_MENU),
  ].sort((a, b) => a - b);
}

const sameWindow = (a: HoursWindow | null, b: HoursWindow | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.fromHour === b.fromHour &&
    a.toHour === b.toHour);

/** Whether `time` is inside a daily UTC window (same arithmetic as the contract). */
function insideWindow(w: HoursWindow, time: number): boolean {
  const day = 86_400_000;
  const opens = w.fromHour * 3_600_000;
  const length = ((((w.toHour - w.fromHour) * 3_600_000) % day) + day) % day;
  const opened = Math.floor((time - opens) / day) * day + opens;
  return time < opened + length;
}

/** `ms` as the value of a datetime-local input, in the browser time zone. */
function toLocalInput(ms: number): string {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleString("es-AR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

const toAda = (lovelace: bigint) => Number(lovelace / 1_000_000n);

const LAST_MERCHANT =
  "Tiene que quedar al menos un comercio. Para frenar todos los pagos, congelá la wallet.";

type SettingsTab =
  "clausulas" | "topes" | "comercios" | "porComercio" | "tiempo" | "wallet";
const TAB_OF: Record<EditSection, SettingsTab> = {
  clauses: "clausulas",
  cap: "topes",
  paymentCap: "topes",
  approval: "topes",
  merchants: "comercios",
  merchantCaps: "comercios",
  hours: "tiempo",
  payCount: "tiempo",
  expiry: "tiempo",
};
const TABS: { id: SettingsTab; label: string }[] = [
  { id: "clausulas", label: "Cláusulas" },
  { id: "topes", label: "Topes" },
  { id: "comercios", label: "Comercios" },
  { id: "tiempo", label: "Horario y llave" },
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
  variant = "modal",
  pendingRef,
  walletError = null,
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
  /** "page": a full page in place of the cards, tabs down the side. */
  variant?: "modal" | "page";
  /** How many changes are drafted and unsigned: the page asks before the back button drops them. */
  pendingRef?: { current: number };
  /** The wallet could not be read: said here, with the way back still on screen. */
  walletError?: string | null;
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
  // undefined = unchanged; null = drop the clause; otherwise the new value.
  const [pendingHours, setPendingHours] = useState<
    HoursWindow | null | undefined
  >(undefined);
  const [pendingPayCount, setPendingPayCount] = useState<
    number | null | undefined
  >(undefined);
  // The expiry as typed in the date input (local time); "" = no expiry.
  const [expiryDraft, setExpiryDraft] = useState<string | null>(null);
  // When the modal opened: the checks against the clock use it.
  // Read on every render: the page can stay open a long time (§10, §12 checks).
  const now = Date.now();
  const [pendingMerchants, setPendingMerchants] = useState<
    { address: string; name: string; cap: string }[]
  >([]);
  const [removedMerchants, setRemovedMerchants] = useState<string[]>([]);
  const [addrDraft, setAddrDraft] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  // The new merchant's own cap per period, in whole tADA; empty = the period cap.
  const [capDraft, setCapDraft] = useState("");
  const [addrError, setAddrError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [phase, setPhase] = useState<"build" | "sign" | "submit" | "confirm">(
    "build",
  );
  const [signError, setSignError] = useState<string | null>(null);
  // Sent but not confirmed in time: the review ends there, without a sign button.
  const [sentTx, setSentTx] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Dev only (?shot=…aj-topes): a tab open for the captures.
  const shotTab = import.meta.env.DEV
    ? (new URLSearchParams(location.search).get("shot") ?? "").match(/aj-(clausulas|topes|comercios|tiempo|wallet)/)?.[1] as SettingsTab | undefined
    : undefined;
  const [tab, setTabRaw] = useState<SettingsTab>(shotTab ?? TAB_OF[focus]);
  const paneFade = useScrollFade<HTMLDivElement>();
  const [slide, setSlide] = useState<"left" | "right" | "none">("none");
  // Inside Comercios: the list, or each merchant's own cap.
  const [merchantSub, setMerchantSub] = useState<"lista" | "topes">(
    focus === "merchantCaps" ? "topes" : "lista",
  );
  const setTab = (requested: SettingsTab) => {
    const next: SettingsTab =
      requested === "porComercio" ? "comercios" : requested;
    if (requested === "porComercio") setMerchantSub("topes");
    else if (requested === "comercios") setMerchantSub("lista");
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

  useEffect(() => setTabRaw(shotTab ?? TAB_OF[focus]), [focus, shotTab]);

  const asPage = variant === "page";
  // Unsigned changes, counted on each render below: leaving asks first.
  const pendingCount = useRef(0);
  const setPendingCount = (n: number) => {
    pendingCount.current = n;
    if (pendingRef) pendingRef.current = n;
  };
  const requestClose = () => {
    const n = pendingCount.current;
    if (
      n > 0 &&
      !window.confirm(
        `Tenés ${n} cambio${n === 1 ? "" : "s"} sin firmar. ¿Salir igual?`,
      )
    )
      return;
    setPendingCount(0);
    onClose();
  };
  // Leaving after a signature (or with nothing pending): no question.
  const closeNow = () => {
    setPendingCount(0);
    onClose();
  };

  // As a page, Escape does not leave: it would drop the drafted changes (and
  // it also closes the date picker of §12).
  useEffect(() => {
    if (asPage) return;
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && !signing && requestClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  useEffect(
    () => () => {
      if (pendingRef) pendingRef.current = 0;
    },
    [pendingRef],
  );

  // A new screen: the heading takes focus and the tab says where you are.
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!asPage) return;
    headingRef.current?.focus();
    const previous = document.title;
    document.title = "Ajustes · Ulysses";
    return () => {
      document.title = previous;
    };
  }, [asPage]);

  const header = (
    <header className="modal-header">
      <div>
        <h2 ref={headingRef} tabIndex={-1}>
          {asPage ? "Ajustes" : "Ajustes del contrato"}
        </h2>
        {!asPage && (
          <span className="modal-sub">
            Cada cambio se firma con tu Lace y queda en la cadena.
          </span>
        )}
      </div>
      <button className="btn btn-small" onClick={requestClose} disabled={signing}>
        {asPage ? "Volver al panel" : "Cerrar"}
      </button>
    </header>
  );
  const frame = (body: ReactNode) => (
    <div
      className={asPage ? "settings-page" : "modal-backdrop"}
      onMouseDown={(e) =>
        !asPage && e.target === e.currentTarget && !signing && requestClose()
      }
    >
      <div
        className={`modal settings-modal glass in${asPage ? " settings-as-page" : ""}`}
        role={asPage ? "region" : "dialog"}
        aria-modal={asPage ? undefined : true}
        aria-label="Ajustes del contrato"
      >
        {header}
        {body}
      </div>
    </div>
  );

  if (!wallet) {
    setPendingCount(0);
    return frame(
      <>
        {loadError && <p className="notice notice-error">{loadError}</p>}
        {walletError ? (
          <div className="modal-body">
            <p className="notice notice-error">{walletError}</p>
          </div>
        ) : (
          <div className="modal-body" aria-busy="true">
            <p className="setting-help" role="status">
              Leyendo la wallet de la cadena…
            </p>
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        )}
      </>,
    );
  }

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
  // The new merchant's own cap: whole tADA up to the period cap; equal to it means no cap of its own.
  const newCapTyped = capDraft.trim();
  const newCapInvalid =
    newCapTyped !== "" &&
    !(
      Number.isInteger(Number(newCapTyped)) &&
      Number(newCapTyped) >= 1 &&
      Number(newCapTyped) <= effCap
    );
  const newCapAtPeriod =
    newCapTyped !== "" && !newCapInvalid && Number(newCapTyped) >= effCap;
  const merchantCapsChanged =
    pendingMerchantCaps !== null &&
    wallet.merchants.some(
      (m) => (pendingMerchantCaps[m] ?? "") !== currentMerchantCaps[m],
    );
  const currentHours: HoursWindow | null = wallet.hours[0] ?? null;
  const currentPayCount = wallet.payCount?.max ?? null;
  const currentExpiry = wallet.expiresAt;
  const effHours = pendingHours !== undefined ? pendingHours : currentHours;
  const effPayCount =
    pendingPayCount !== undefined ? pendingPayCount : currentPayCount;
  const expiryText =
    expiryDraft ?? (currentExpiry !== null ? toLocalInput(currentExpiry) : "");
  const draftExpiry = expiryText === "" ? null : new Date(expiryText).getTime();
  const expiryChanged = expiryDraft !== null && draftExpiry !== currentExpiry;
  const conflicts: string[] = [];
  if (expiryChanged && draftExpiry !== null && Number.isNaN(draftExpiry))
    conflicts.push("§12 La fecha de vencimiento no es válida.");
  else if (
    expiryChanged &&
    draftExpiry !== null &&
    draftExpiry <= now + 600_000
  )
    conflicts.push(
      "§12 El vencimiento tiene que ser al menos 10 minutos en el futuro. Para frenar al agente ya, congelá la wallet.",
    );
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
  const hoursChanged =
    pendingHours !== undefined && !sameWindow(pendingHours, currentHours);
  const payCountChanged =
    pendingPayCount !== undefined && pendingPayCount !== currentPayCount;
  const hasPending =
    hoursChanged ||
    payCountChanged ||
    expiryChanged ||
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
    hours: currentHours !== null ? "on" : "off",
    payCount: currentPayCount !== null ? "on" : "off",
    expiry: currentExpiry !== null ? "on" : "off",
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
    // A new merchant with its own cap turns §9 on when signed.
    merchantCaps:
      anyCap(merchantCapsDraft) ||
      pendingMerchants.some((m) => m.cap && Number(m.cap) < effCap)
        ? "on"
        : "off",
    hours: effHours !== null ? "on" : "off",
    payCount: effPayCount !== null ? "on" : "off",
    expiry: expiryText !== "" ? "on" : "off",
  };
  // Wallets deployed before §10 to §12 do not have them in their factory menus.
  const newClausesDeployed = "hoursMenu" in record.scripts;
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
    } else if (k === "hours") {
      if (next === currentToggles.hours) setPendingHours(undefined);
      else setPendingHours(next === "off" ? null : hoursMenu(record)[0]!);
    } else if (k === "payCount") {
      if (next === currentToggles.payCount) setPendingPayCount(undefined);
      else
        setPendingPayCount(
          next === "off" ? null : pick(paymentCountMenu(record), 10),
        );
    } else if (k === "expiry") {
      if (next === currentToggles.expiry) setExpiryDraft(null);
      else
        setExpiryDraft(
          next === "off" ? "" : toLocalInput(Date.now() + 30 * 86_400_000),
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
      {
        address: result.normalized,
        name: nameResult.normalized,
        cap: capDraft.trim(),
      },
    ]);
    setAddrDraft("");
    setNameDraft("");
    setCapDraft("");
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
      // Ajustes may have been open a while: re-read the rules on chain right
      // before building, once a payment still in flight has settled.
      setPhase("build");
      await settleChain({ ulyssesCtx });
      const fresh = await activeRules(ulyssesCtx);
      if (!sameRules(fresh, currentRules)) {
        setCurrentRules(fresh);
        onWalletChange(await readWallet(ulyssesCtx, fresh));
        setReviewing(false);
        throw new UserFacingError(
          "Las reglas cambiaron mientras editabas (desde otra pestaña o dispositivo). Revisá tus cambios sobre las reglas de ahora y volvé a firmar.",
        );
      }
      const removed = (m: string) => removedMerchants.includes(m);
      let to = currentRules;
      if (pendingCapAda !== null) to = withCap(to, pendingCapAda);
      if (pendingApproval !== undefined)
        to = withApprovalThreshold(to, pendingApproval);
      if (pendingPaymentCap !== undefined)
        to = withPaymentCap(to, pendingPaymentCap);
      // A new merchant with its own cap below the period cap: it joins §9
      // (with the existing merchants' caps as drafted).
      const newCaps = pendingMerchants.flatMap((m) =>
        m.cap && Number(m.cap) < effCap
          ? [{ merchant: m.address, ada: Number(m.cap) }]
          : [],
      );
      if (newCaps.length) {
        const draft = pendingMerchantCaps ?? currentMerchantCaps;
        to = withMerchantCaps(to, [
          ...wallet!.merchants.flatMap((m) =>
            draft[m] && !removed(m)
              ? [{ merchant: m, ada: Number(draft[m]) }]
              : [],
          ),
          ...newCaps,
        ]);
      } else if (merchantCapsChanged && pendingMerchantCaps)
        to = withMerchantCaps(
          to,
          wallet!.merchants.flatMap((m) =>
            pendingMerchantCaps[m] && !removed(m)
              ? [{ merchant: m, ada: Number(pendingMerchantCaps[m]) }]
              : [],
          ),
        );
      if (hoursChanged) to = withHours(to, pendingHours ?? null);
      if (payCountChanged) to = withPaymentCount(to, pendingPayCount ?? null);
      if (expiryChanged) to = withExpiry(to, draftExpiry);
      for (const m of removedMerchants) to = withoutMerchant(to, m);
      for (const m of pendingMerchants) to = withAddedMerchant(to, m.address);
      if (!hasMerchantList(to)) throw new UserFacingError(LAST_MERCHANT);

      // Retries once with a re-registration if a rule credential was registered beforehand.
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
          setSentTx(txHash);
          return;
        }
      }

      for (const m of pendingMerchants)
        setMerchantMeta(m.address, { name: m.name, category: "otro" });
      onWalletChange(await readWallet(ulyssesCtx, to));
      closeNow();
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
  // A wallet set up from the CLI or MCP may carry several windows or expiries:
  // an edit here replaces all of them, so say so before signing.
  if (hoursChanged && wallet.hours.length > 1)
    changes.push(
      `§10 Se quitan las ${wallet.hours.length} franjas actuales (${wallet.hours.map(hoursAr).join(", ")})`,
    );
  const expiryCount = wallet.rules.filter(
    (r) => r.rule?.kind === "expiry",
  ).length;
  if (expiryChanged && expiryCount > 1)
    changes.push(`§12 Se quitan los ${expiryCount} vencimientos actuales`);
  if (hoursChanged)
    changes.push(
      pendingHours
        ? `§10 Pagos solo de ${hoursAr(pendingHours)} (hora argentina)`
        : "§10 Quitar el horario permitido",
    );
  if (payCountChanged)
    changes.push(
      pendingPayCount !== null && pendingPayCount !== undefined
        ? `§11 Hasta ${pendingPayCount} pagos por período`
        : "§11 Quitar el límite de pagos por período",
    );
  if (expiryChanged)
    changes.push(
      draftExpiry !== null && !Number.isNaN(draftExpiry)
        ? `§12 La llave del agente vence el ${formatDate(draftExpiry)}`
        : "§12 Quitar el vencimiento de la llave",
    );
  for (const m of removedMerchants)
    changes.push(`§2 Quitar ${getMerchantMeta(m)?.name ?? shortAddress(m)}`);
  for (const m of pendingMerchants)
    changes.push(
      `§2 Agregar ${escapeForDisplay(m.name)} (${shortAddress(m.address)})` +
        (m.cap && Number(m.cap) < effCap
          ? `, con tope propio de ${m.cap} tADA por período`
          : ""),
    );

  setPendingCount(hasPending && !sentTx ? changes.length : 0);
  return frame(
      <>
        {loadError && <p className="notice notice-error">{loadError}</p>}

        {!reviewing && currentRules && (
          <div
            className="settings-tabs"
            role="tablist"
            aria-label="Secciones del contrato"
          >
            {TABS.filter((t) => t.id !== "tiempo" || newClausesDeployed).map(
              (t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  className={`settings-tab${tab === t.id ? " is-on" : ""}${t.id === "wallet" ? " is-danger" : ""}`}
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                </button>
              ),
            )}
          </div>
        )}

        {!reviewing && currentRules && (
          <div className="modal-body" role="tabpanel">
            <div key={tab} ref={paneFade} className={`tab-pane slide-${slide}`}>
              {tab === "clausulas" && (
                <ClausesTab
                  current={currentToggles}
                  draft={draftToggles}
                  onToggle={toggleClause}
                  onGoTo={setTab}
                  unavailable={
                    newClausesDeployed ? [] : ["hours", "payCount", "expiry"]
                  }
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
                <div
                  className={`merchant-sub is-${merchantSub}`}
                  role="tablist"
                  aria-label="Comercios"
                >
                  <span className="merchant-sub-thumb" aria-hidden="true" />
                  <button
                    role="tab"
                    aria-selected={merchantSub === "lista"}
                    className={merchantSub === "lista" ? "is-on" : ""}
                    onClick={() => setMerchantSub("lista")}
                  >
                    Lista
                  </button>
                  <button
                    role="tab"
                    aria-selected={merchantSub === "topes"}
                    className={merchantSub === "topes" ? "is-on" : ""}
                    onClick={() => setMerchantSub("topes")}
                  >
                    Tope por comercio
                  </button>
                </div>
              )}
              {tab === "comercios" && merchantSub === "lista" && (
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
                            <CopyButton value={m} label="Copiar la dirección del comercio" />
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
                          <CopyButton value={m.address} label="Copiar la dirección del comercio" />
                          {" · "}
                          {m.cap && Number(m.cap) < effCap
                            ? `tope ${m.cap} tADA`
                            : "tope general"}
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
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={effCap}
                      step={1}
                      placeholder={`Tope ${effCap}`}
                      aria-label="Tope propio por período, en tADA"
                      aria-describedby="new-merchant-cap-help"
                      title="Lo máximo que este comercio puede cobrar por período. Vacío: el tope general."
                      value={capDraft}
                      onChange={(e) => setCapDraft(e.target.value)}
                      className="add-merchant-cap"
                    />
                    <button
                      className="btn btn-small"
                      onClick={addMerchant}
                      disabled={!addrDraft.trim() || newCapInvalid}
                    >
                      Agregar
                    </button>
                  </div>
                  <p
                    id="new-merchant-cap-help"
                    className={
                      newCapInvalid
                        ? "notice notice-error small"
                        : "setting-help"
                    }
                  >
                    {newCapInvalid
                      ? `El tope propio tiene que ser un número entero entre 1 y ${effCap} tADA (el tope por período). Vacío: rige el general.`
                      : newCapAtPeriod
                        ? `${capDraft.trim()} tADA no es menor que el tope por período (${effCap}): el comercio queda con el tope general, sin tope propio.`
                        : `Tope propio: opcional, entre 1 y ${effCap} tADA. Solo cuenta si es menor que el tope por período.`}
                  </p>
                  {pendingMerchants.some(
                    (m) => m.cap && Number(m.cap) >= effCap,
                  ) && (
                    <p className="setting-help">
                      {pendingMerchants
                        .filter((m) => m.cap && Number(m.cap) >= effCap)
                        .map((m) => escapeForDisplay(m.name) || "Comercio nuevo")
                        .join(", ")}
                      : el tope que escribiste no es menor que el tope por
                      período ({effCap} tADA), así que queda con el tope general.
                    </p>
                  )}
                  {addrError && (
                    <p className="notice notice-error small">{addrError}</p>
                  )}
                </section>
              )}
              {tab === "comercios" && merchantSub === "topes" && (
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
                    tADA enteros (hasta {effCap}, el tope por período). Vacío:
                    sin tope propio, solo el general.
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
                          max={effCap}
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
                      {effCap} (el tope por período).
                    </p>
                  )}
                </section>
              )}
              {tab === "tiempo" && (
                <>
                  <section
                    id="settings-hours"
                    className={focus === "hours" ? "is-focus" : undefined}
                  >
                    <h3>§10 Horario permitido</h3>
                    <p className="setting-help">
                      El agente solo paga dentro de esta franja, todos los días
                      (hora argentina). Un pago grande que apruebes también
                      tiene que entrar en el horario.
                    </p>
                    <div className="choice-grid">
                      {[
                        ...hoursMenu(record).map(
                          (w) => w as HoursWindow | null,
                        ),
                        null,
                      ].map((w) => {
                        const selected = sameWindow(effHours, w);
                        return (
                          <button
                            key={w ? `${w.fromHour}-${w.toHour}` : "none"}
                            role="radio"
                            aria-checked={selected}
                            className={`choice${selected ? " is-selected" : ""}`}
                            title={
                              w
                                ? `${w.fromHour} a ${w.toHour} h UTC`
                                : undefined
                            }
                            onClick={() =>
                              setPendingHours(
                                sameWindow(w, currentHours) ? undefined : w,
                              )
                            }
                          >
                            <span className="choice-value num">
                              {w ? hoursAr(w) : "Sin"}
                            </span>
                            <span className="choice-tag">
                              {sameWindow(w, currentHours)
                                ? "actual"
                                : w === null
                                  ? "sin horario"
                                  : "hora AR"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {hoursChanged &&
                      effHours &&
                      !insideWindow(effHours, now) && (
                        <p className="notice notice-warn small">
                          Ahora está fuera de esa franja: el agente no va a
                          poder pagar hasta que abra.
                        </p>
                      )}
                  </section>

                  <section
                    id="settings-payCount"
                    className={focus === "payCount" ? "is-focus" : undefined}
                  >
                    <h3>§11 Pagos por período</h3>
                    <p className="setting-help">
                      Como mucho esta cantidad de pagos por período, aunque
                      quede tope. Cambiar el número empieza la cuenta de nuevo.
                      {wallet.payCount
                        ? ` En este período lleva ${wallet.payCount.countThisPeriod}.`
                        : ""}
                    </p>
                    <div className="choice-grid">
                      {[
                        ...paymentCountMenu(record).map(
                          (n) => n as number | null,
                        ),
                        null,
                      ].map((n) => {
                        const selected = effPayCount === n;
                        return (
                          <button
                            key={n ?? "none"}
                            role="radio"
                            aria-checked={selected}
                            className={`choice${selected ? " is-selected" : ""}`}
                            onClick={() =>
                              setPendingPayCount(
                                n === currentPayCount ? undefined : n,
                              )
                            }
                          >
                            <span className="choice-value num">
                              {n === null ? "Sin" : n}
                            </span>
                            <span className="choice-tag">
                              {n === currentPayCount
                                ? "actual"
                                : n === null
                                  ? "sin límite"
                                  : "pagos"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section
                    id="settings-expiry"
                    className={focus === "expiry" ? "is-focus" : undefined}
                  >
                    <h3>§12 Vencimiento de la llave del agente</h3>
                    <p className="setting-help">
                      Desde esta fecha el agente ya no puede pagar. Para
                      renovarlo, poné una fecha nueva y firmá. Vacío: la llave
                      no vence.
                    </p>
                    {currentExpiry !== null && currentExpiry <= now && (
                      <p className="notice notice-warn small">
                        La llave venció el {formatDate(currentExpiry)}: el
                        agente no puede pagar hasta que la renueves.
                      </p>
                    )}
                    <div className="add-merchant-form">
                      <input
                        type="datetime-local"
                        aria-label="Fecha de vencimiento de la llave del agente"
                        value={expiryText}
                        min={toLocalInput(now + 600_000)}
                        onChange={(e) => setExpiryDraft(e.target.value)}
                      />
                      <button
                        className="btn btn-small"
                        onClick={() => setExpiryDraft("")}
                        disabled={expiryText === ""}
                      >
                        Sin vencimiento
                      </button>
                    </div>
                  </section>
                </>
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

            {signError && (
              <p className="notice notice-warn" role="alert">
                {signError}
              </p>
            )}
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
                onClick={() => {
                  setSignError(null);
                  setReviewing(true);
                }}
              >
                Revisar y firmar
              </button>
            </div>
          </div>
        )}

        {reviewing && sentTx && (
          <div className="modal-body">
            <h3>Enviado, esperando la red</h3>
            <ul className="review-list">
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <p className="notice" role="status">
              El cambio ya está firmado y enviado (tx {sentTx.slice(0, 12)}…),
              pero la red todavía no lo confirmó. Puede tardar unos minutos: no
              hace falta firmarlo de nuevo. Cuando se confirme, lo vas a ver en
              la pestaña Contrato del panel.
            </p>
            <div className="modal-foot">
              <span />
              <button className="btn btn-primary" onClick={closeNow}>
                Volver al contrato
              </button>
            </div>
          </div>
        )}

        {reviewing && !sentTx && (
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
                onClick={() => {
                  setSignError(null);
                  setReviewing(false);
                }}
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
      </>,
  );
}
