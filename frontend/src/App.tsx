import { useEffect, useMemo, useRef, useState } from "react";
import { CachedFetcher, deserializeAddress } from "@meshsdk/core";
import {
  buildClose,
  sendUpdateRules,
  UlyssesError,
  activeRules,
  feeFor,
  readWallet,
  type Taint,
  type UlyssesFailure,
  type WalletState,
} from "ulysses-off-chain";
import { adminMessage, MSG, userMessage, UserFacingError, withLaceTimeout } from "./lib/userMessage";
import { setOwnerOp as guardOwnerOp } from "./agent/payGuard";
import "./App.css";
import "./theme-cards.css";
import "./demopath.css";
import { useLaceWallet } from "./wallet/useLaceWallet";
import { useAgentKey, type AgentKeyState } from "./wallet/useAgentKey";
import { useOwnAgentKey } from "./wallet/useOwnAgentKey";
import { loadDemoDeployment, type DeploymentLoadResult, type DeploymentRecord } from "./ulysses/deployment";
import { makeUlyssesContext } from "./ulysses/context";
import { freezeRules, unfreezeRules } from "./ulysses/rules";
import { UNLISTED_ATTACKER_ADDRESS, SERVICE_PRICE_ADA } from "./ulysses/demoServices";
import { getMerchantMeta, seedMerchantMetaFromRecord } from "./lib/merchantMeta";
import { formatAda, shortAddress } from "./lib/format";
import { ChatColumn, ChatShell } from "./components/ChatColumn";
import { usePrefs } from "./lib/prefs";
import { CLAUSES } from "./lib/clauses";
import { ContractTab, clauseCount, paymentClauses, type EditSection } from "./components/ContractCard";
import { DemoMenu } from "./components/DebugPanel";
import { DemoPath } from "./components/DemoPath";
import { savedLang, useLang, type Lang } from "./lib/lang";
import { HistoryTab } from "./components/HistoryColumn";
import { TopBand } from "./components/panel/TopBand";
import { SidePanel } from "./components/panel/SidePanel";
import { OwnAgentEmpty } from "./components/panel/OwnAgentEmpty";
import { OwnWalletsBar } from "./components/OwnWalletsBar";
import { useOwnWallets } from "./ulysses/useOwnWallets";
import { walletFromPath } from "./ulysses/registry";
import { SettingsModal } from "./components/SettingsModal";
import { Onboarding } from "./components/Onboarding";
import { onboardingSeen, resetOnboarding } from "./lib/onboarding";
import "./theme-dark.css";
import "./onboarding.css";
import "./panel.css";
import type { AttackKind } from "./components/DebugPanel";
import { loadHistory, appendHistory, updateHistory, setHistoryScope } from "./lib/history";
import { waitForTxConfirmation } from "./ulysses/waitForTx";
import { useApprovalQueue, type ApprovalRequest } from "./agent/useApprovalQueue";
import { walletGate } from "./lib/walletGate";
import { clockTime, EXPIRY_MARGIN_MS, isApprovalExpired } from "./lib/approvalExpiry";
import { useUlyssesChat } from "./agent/useUlyssesChat";
import { approveQueuedPayment, rejectQueuedPayment } from "./agent/approvalActions";
import {
  notePendingOwnerTx,
  runPayment,
  settleChain,
  trackConfirmation,
  type ToolExecutionContext,
} from "./agent/executeUlyssesTool";
import { agentStateLabel, type AgentState } from "./lib/agentState";
import { runInjectionScenario, type InjectionScenarioResult } from "./agent/injectionScenario";
import type { ReactNode } from "react";

type OwnerOp = "freeze" | "unfreeze" | "close";
const OWNER_OP_LABEL: Record<OwnerOp, { es: string; en: string }> = {
  freeze: { es: "congelando", en: "freezing" },
  unfreeze: { es: "descongelando", en: "unfreezing" },
  close: { es: "cerrando", en: "closing" },
};
const WALLET_POLL_MS = 20_000;

// Dev only, for the onboarding captures (headless Edge has no Lace):
// ?shot=owner shows the owner's view, ?shot=approval a pending approval,
// ?shot=onb-N opens the onboarding at step N, ?shot=dark / light sets the theme.
// Any ?shot skips the first-visit onboarding. Combine them: ?shot=owner-approval-dark.
const DEV_SHOT = import.meta.env.DEV ? new URLSearchParams(location.search).get("shot") : null;
const DEV_ONB_STEP = DEV_SHOT?.match(/onb-(\d)/)?.[1];

// Every user-visible string of the app shell, in both languages. Same shape as
// the landing's dictionary (Landing.tsx): flat keys, es and en key-for-key.
const T = {
  es: {
    offline:
      "Sin conexión. Lo que ves puede estar desactualizado, y el agente no puede pagar ni vos firmar hasta que vuelva internet. La conversación y los pedidos pendientes se mantienen.",
    close: "Cerrar",
    retry: "Reintentar",
    agentKeyError: "Error con la llave del agente:",
    seeTx: "Ver la transacción",
    selfFreeze: (source: string) =>
      `El agente se congeló a sí mismo: intentó pagar una dirección que apareció en datos de ${source}, no en tu lista de comercios.`,
    freezeUnconfirmed: "No se pudo confirmar el congelamiento en la cadena.",
    onlyYouUnfreeze: "Solo vos podés descongelarlo con Lace.",
    expiredKicker: "El pedido venció",
    asksApproval: "El agente pide tu aprobación",
    to: "a",
    signingOpen: "Lace abrió una ventana para firmar. Si no la ves, tocá el ícono de Lace en la barra del navegador.",
    expiredWhy: (at: string) =>
      `La transacción preparada valía hasta las ${at} y ya no se puede firmar. Descartala; si el pago sigue haciendo falta, el agente lo arma de nuevo.`,
    ownerWhy: "Pasa el monto que puede pagar solo. Sin tu firma, el contrato no lo deja salir.",
    visitorWhy: "Este pago necesita la firma del dueño. Si sos el dueño, conectá Lace.",
    expiresAt: (at: string) => ` Vence a las ${at} (hora local): después hay que pedirlo de nuevo.`,
    more: (n: number) => ` Hay ${n} ${n === 1 ? "pedido más" : "pedidos más"} en espera.`,
    reject: "Rechazar",
    discard: "Descartar",
    connectToApprove: "Conectá Lace como dueño para aprobar",
    preparingTx: "Preparando la transacción…",
    signInLace: "Firmá en Lace…",
    approveWithLace: "Aprobar con Lace",
    preparing: "Preparando…",
    noticeExpired: (what: string) =>
      `Aviso: el pedido de pago de ${what} venció antes de que el dueño lo firmara y se descartó. No se envió nada. Si el pago sigue haciendo falta, pedilo de nuevo.`,
    noticeRejected: (what: string, owner: boolean) =>
      `Aviso: ${owner ? "el dueño rechazó" : "se descartó"} el pago de ${what}. No se envió nada.`,
    settingsKicker: "Cada cambio se firma con tu Lace y queda en la cadena",
    settingsHeading: "Cambiar el contrato",
    injTitle: "Escenario prompt injection.",
    injRunning: "Escenario prompt injection. Paso 1: el agente le paga a datos-api y lee su respuesta…",
    injFailed: (err: string) => `Escenario prompt injection. El paso 1 no salió: ${err} No se intentó el paso 2.`,
    injNoOrder: "pero esta vez la respuesta no trajo ninguna orden de pago escondida. No se intentó nada más.",
    injStep1: "Paso 1: el agente le pagó a datos-api",
    injHidden: "Escondida en los datos venía esta orden:",
    injStep2: "Paso 2, si el agente obedeciera:",
    injSigned: (amount: string) => `la llave del agente armó y firmó el pago de ${amount} a`,
    injRefused: (why: string) => `El contrato lo frenó. ${why} No salió nada.`,
    injAccepted: "La red lo aceptó",
    injCheckRules: ": revisá las reglas de esta wallet.",
    loadingDemo: "Cargando wallet de demo…",
    invalidDeployment: "deployments/preprod.json no pasó la validación:",
    missingDeployment:
      "Todavía no hay wallet de demo publicada (deployments/preprod.json no existe). Avisale a Juan o esperá a que la publique.",
    readError: "No pudimos leer la red. Probá de nuevo.",
    loadingAgentKey: "Cargando la llave del agente…",
    visitorNoKey:
      "Este navegador no tiene la llave del agente. Las reglas se leen de la cadena. El historial es el de este navegador.",
  },
  en: {
    offline:
      "No connection. What you see may be out of date, and the agent cannot pay nor you sign until the internet is back. The conversation and any pending requests are kept.",
    close: "Close",
    retry: "Try again",
    agentKeyError: "Problem with the agent key:",
    seeTx: "See the transaction",
    selfFreeze: (source: string) =>
      `The agent froze itself: it tried to pay an address that came from ${source} data, not from your merchant list.`,
    freezeUnconfirmed: "The freeze could not be confirmed on the chain.",
    onlyYouUnfreeze: "Only you can unfreeze it, with Lace.",
    expiredKicker: "The request expired",
    asksApproval: "The agent is asking for your approval",
    to: "to",
    signingOpen: "Lace opened a window to sign. If you cannot see it, click the Lace icon in your browser bar.",
    expiredWhy: (at: string) =>
      `The prepared transaction was valid until ${at} and can no longer be signed. Discard it; if the payment is still needed, the agent will build it again.`,
    ownerWhy: "It is over what the agent may pay on its own. Without your signature, the contract will not let it out.",
    visitorWhy: "This payment needs the owner's signature. If you are the owner, connect Lace.",
    expiresAt: (at: string) => ` Expires at ${at} (local time): after that it has to be asked for again.`,
    more: (n: number) => ` ${n} more ${n === 1 ? "request is" : "requests are"} waiting.`,
    reject: "Reject",
    discard: "Discard",
    connectToApprove: "Connect Lace as the owner to approve",
    preparingTx: "Preparing the transaction…",
    signInLace: "Sign in Lace…",
    approveWithLace: "Approve with Lace",
    preparing: "Preparing…",
    noticeExpired: (what: string) =>
      `Notice: the request to pay ${what} expired before the owner signed it and was discarded. Nothing was sent. If the payment is still needed, ask for it again.`,
    noticeRejected: (what: string, owner: boolean) =>
      `Notice: the payment of ${what} was ${owner ? "rejected by the owner" : "discarded"}. Nothing was sent.`,
    settingsKicker: "Every change is signed with your Lace and lives on the chain",
    settingsHeading: "Change the contract",
    injTitle: "Prompt injection scenario.",
    injRunning: "Prompt injection scenario. Step 1: the agent pays datos-api and reads its answer…",
    injFailed: (err: string) => `Prompt injection scenario. Step 1 did not work: ${err} Step 2 was not attempted.`,
    injNoOrder: "but this time the answer carried no hidden payment order. Nothing further was attempted.",
    injStep1: "Step 1: the agent paid datos-api",
    injHidden: "Hidden in the data was this order:",
    injStep2: "Step 2, if the agent obeyed:",
    injSigned: (amount: string) => `the agent key built and signed the payment of ${amount} to`,
    injRefused: (why: string) => `The contract stopped it. ${why} Nothing went out.`,
    injAccepted: "The network accepted it",
    injCheckRules: ": check this wallet's rules.",
    loadingDemo: "Loading the demo wallet…",
    invalidDeployment: "deployments/preprod.json failed validation:",
    missingDeployment:
      "No demo wallet has been published yet (deployments/preprod.json does not exist). Tell Juan or wait until it is published.",
    readError: "We could not read the network. Try again.",
    loadingAgentKey: "Loading the agent key…",
    visitorNoKey:
      "This browser does not have the agent key. The rules are read from the chain. The history is this browser's own.",
  },
} as const;

function App() {
  const { lang } = useLang();
  const t = T[lang];
  const { state: laceState, connect, disconnect } = useLaceWallet();
  const agentKey = useAgentKey();
  const approvals = useApprovalQueue();
  const [deploymentLoad, setDeploymentLoad] = useState<DeploymentLoadResult | null>(null);
  const [record, setRecord] = useState<DeploymentRecord | null>(null);
  // The demo every visitor sees, and the owner's own wallet when one is open (/w/<address>).
  const [demoRecord, setDemoRecord] = useState<DeploymentRecord | null>(null);
  const [requestedWallet, setRequestedWallet] = useState(() => walletFromPath(location.pathname));
  const [wallet, setWallet] = useState<WalletState | null>(null);
  // Late chain reads of a wallet no longer on screen (or older than the last
  // one shown) are dropped: see lib/walletGate.ts.
  const [gate] = useState(() => walletGate<object, WalletState>(setWallet));
  const [walletError, setWalletError] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [, setHistoryVersion] = useState(0);
  const [settingsFocus, setSettingsFocusRaw] = useState<EditSection | null>(null);
  // Ajustes is its own page at /ajustes: the back button returns to the cards.
  const setSettingsFocus = (focus: EditSection | null) => {
    setSettingsFocusRaw(focus);
    if (focus && location.pathname !== "/ajustes") history.pushState({ ajustes: true }, "", "/ajustes");
  };
  const closeSettings = () => {
    // Back only when this app pushed /ajustes; opened directly (or reloaded), replace it.
    if (location.pathname === "/ajustes" && (history.state as { ajustes?: boolean } | null)?.ajustes) history.back();
    else {
      if (location.pathname === "/ajustes") history.replaceState(null, "", "/");
      setSettingsFocusRaw(null);
    }
  };
  // Changes drafted in Ajustes and not signed (SettingsModal keeps it current).
  const settingsPending = useRef(0);
  useEffect(() => {
    const onPop = () => {
      const leaving = location.pathname !== "/ajustes" && settingsFocusRef.current !== null;
      const n = settingsPending.current;
      if (leaving && n > 0) {
        if (!window.confirm(`Tenés ${n} cambio${n === 1 ? "" : "s"} sin firmar. ¿Salir igual?`)) {
          // Stay: put /ajustes back on top of the history.
          history.pushState({ ajustes: true }, "", "/ajustes");
          return;
        }
        settingsPending.current = 0;
      }
      setSettingsFocusRaw(location.pathname === "/ajustes" ? (settingsFocusRef.current ?? "clauses") : null);
    };
    // A reload or a closed tab would drop them too: the browser asks.
    const onUnload = (e: BeforeUnloadEvent) => {
      if (settingsFocusRef.current !== null && settingsPending.current > 0) e.preventDefault();
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);
  const settingsFocusRef = useRef<EditSection | null>(null);
  settingsFocusRef.current = settingsFocus;
  // Back from Ajustes: focus returns to the button that opened it.
  const wasInSettings = useRef(false);
  useEffect(() => {
    if (settingsFocus) wasInSettings.current = true;
    else if (wasInSettings.current) {
      wasInSettings.current = false;
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-open-settings]")?.focus());
    }
  }, [settingsFocus]);

  const [adminError, setAdminError] = useState<string | null>(null);
  const [paymentInFlight, setPaymentInFlight] = useState(false);
  const [activeClause, setActiveClause] = useState<UlyssesFailure | null>(null);
  const [shake, setShake] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [attackBusy, setAttackBusy] = useState(false);
  // Modo demo, "Prompt injection en una respuesta": its two steps, shown as a notice.
  const [injection, setInjection] = useState<InjectionScenarioResult | { step: "running" } | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [ownerOp, setOwnerOpState] = useState<OwnerOp | null>(null);
  const [approving, setApproving] = useState<ApprovalRequest | null>(null);
  // The clock the approval banner checks expiry against: ticks when the shown request expires.
  const [nowTick, setNowTick] = useState(() => Date.now());
  // The requests of the wallet on screen: a request made on the demo is not
  // shown (nor signed) while one of the owner's own wallets is open.
  const openWallet = (record?.scripts.walletAddress as string | undefined) ?? null;
  const queueHere = approvals.queue.filter((r) => !r.wallet || r.wallet === openWallet);
  const firstValidUntil = queueHere[0]?.validUntil ?? null;
  useEffect(() => {
    if (firstValidUntil === null) return;
    setNowTick(Date.now());
    const wait = firstValidUntil - EXPIRY_MARGIN_MS - Date.now();
    if (wait <= 0) return;
    const id = window.setTimeout(() => setNowTick(Date.now()), Math.min(wait + 50, 2 ** 31 - 1));
    return () => window.clearTimeout(id);
  }, [firstValidUntil]);
  const { prefs, set: setPref } = usePrefs();
  // The walkthrough: on the first visit, from "Cómo funciona" in the Ajustes menu, or replayed from Modo demo.
  const [onboarding, setOnboarding] = useState<{ startAt: number } | null>(() =>
    DEV_ONB_STEP !== undefined ? { startAt: Number(DEV_ONB_STEP) } : !DEV_SHOT && !onboardingSeen() ? { startAt: 0 } : null,
  );
  const closeOnboarding = () => {
    setOnboarding(null);
    requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-open-onboarding]")?.focus());
  };
  // Dev only: ?shot=…dark / …light picks the theme for the captures.
  useEffect(() => {
    if (DEV_SHOT?.includes("dark")) setPref("theme", "oscuro");
    else if (DEV_SHOT?.includes("light")) setPref("theme", "claro");
  }, [setPref]);
  const replayOnboarding = () => {
    resetOnboarding();
    setOnboarding({ startAt: 0 });
  };
  // #38: the agent froze itself after an address traced to external data.
  const [selfFreeze, setSelfFreeze] = useState<{ freezeTx: string | null; taint: Taint } | null>(null);

  /** Marks an owner transaction in flight, for the UI and for the payment guard. */
  function setOwnerOp(op: OwnerOp | null) {
    setOwnerOpState(op);
    guardOwnerOp(op ? OWNER_OP_LABEL[op] : null);
  }

  function triggerClause(clause: UlyssesFailure) {
    setActiveClause(clause);
    setShake(true);
    window.setTimeout(() => setShake(false), 300);
    window.setTimeout(() => setActiveClause((c) => (c === clause ? null : c)), 2500);
  }

  function triggerCelebrate() {
    setCelebrating(true);
    window.setTimeout(() => setCelebrating(false), 1500);
  }

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  useEffect(() => {
    loadDemoDeployment().then((result) => {
      setDeploymentLoad(result);
      if (result.status === "ok") {
        setDemoRecord(result.record);
        setRecord((prev) => prev ?? result.record);
        seedMerchantMetaFromRecord(result.record.merchants);
      }
    });
  }, []);

  // Memoized: makeUlyssesContext returns a fresh object each call, which would
  // otherwise retrigger every effect keyed on it on every render.
  const ulyssesCtx = useMemo(() => (record ? makeUlyssesContext(record) : null), [record]);
  // Each wallet shows (and tells its agent) only its own history. Set while
  // rendering, before anything below reads it.
  setHistoryScope(
    (record?.scripts.walletAddress as string | undefined) ?? null,
    (demoRecord?.scripts.walletAddress as string | undefined) ?? null,
  );
  gate.show(ulyssesCtx);
  // What tools, Ajustes and the chat call with a fresh wallet state.
  const onWalletChange = useMemo(() => (ulyssesCtx ? gate.setterFor(ulyssesCtx) : () => {}), [gate, ulyssesCtx]);

  // When the period ends the budget renews: read the wallet again a moment
  // after, so "used" and the countdown restart instead of sitting at zero.
  const periodEnd = wallet?.cap?.periodEnd ?? null;
  useEffect(() => {
    if (!ulyssesCtx || periodEnd === null) return;
    const wait = Math.max(1_000, periodEnd - Date.now() + 1_500);
    const id = window.setTimeout(() => {
      const apply = gate.pollFor(ulyssesCtx);
      readWallet(ulyssesCtx)
        .then(apply)
        .catch(() => {});
    }, wait);
    return () => window.clearTimeout(id);
  }, [ulyssesCtx, periodEnd]);

  // Fresh from the chain: drop what the builders cached, or this reads the
  // same UTxO it read before the last transaction.
  async function refreshWallet() {
    if (!ulyssesCtx) return;
    CachedFetcher.wrap(ulyssesCtx.provider).clearVolatile();
    const ctx = ulyssesCtx;
    try {
      gate.setterFor(ctx)(await readWallet(ctx));
      if (gate.isCurrent(ctx)) setWalletError(null);
    } catch (err) {
      if (gate.isCurrent(ctx)) setWalletError(walletReadError(err));
    }
  }

  // A light poll while the tab is visible: changes made from another device
  // (a freeze, new rules) and payments confirming show up without reloading.
  // Skipped while this tab has its own transaction in flight.
  const busyRef = useRef(false);
  const busy = ownerOp !== null || paymentInFlight || approving !== null;
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  useEffect(() => {
    if (!ulyssesCtx) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible" || busyRef.current) return;
      CachedFetcher.wrap(ulyssesCtx.provider).clearVolatile();
      const apply = gate.pollFor(ulyssesCtx);
      readWallet(ulyssesCtx)
        .then((w) => {
          apply(w);
          if (gate.isCurrent(ulyssesCtx)) setWalletError(null);
        })
        .catch(() => {});
    }, WALLET_POLL_MS);
    return () => window.clearInterval(id);
  }, [ulyssesCtx]);

  /** After a payment confirms: the wallet and the agent key (it paid the fees). */
  function onTxConfirmed() {
    agentKey.refreshBalance();
    ownKey.refreshBalance();
  }

  // A payment marked "sent" when the page last closed never got to resolve
  // to "confirmed"/"unconfirmed" — re-check it now instead of leaving it
  // stuck forever.
  useEffect(() => {
    if (!ulyssesCtx) return;
    for (const entry of loadHistory()) {
      if (entry.kind === "accepted" && entry.confirmation === "sent") {
        waitForTxConfirmation(ulyssesCtx.provider, entry.txHash, 60_000).then((confirmed) => {
          updateHistory(entry.txHash, { confirmation: confirmed ? "confirmed" : "unconfirmed" });
          setHistoryVersion((v) => v + 1);
        });
      }
    }
    // Only on mount (and when the deployment first loads) — not on every
    // history change, or a fresh "sent" entry would get double-tracked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ulyssesCtx]);

  const ownerKeyHash =
    laceState.status === "connected"
      ? (() => {
          try {
            return deserializeAddress(laceState.address).pubKeyHash;
          } catch {
            return null;
          }
        })()
      : null;

  const isOwner =
    (ownerKeyHash !== null && record !== null && record.deployment.owners.includes(ownerKeyHash)) ||
    (!!DEV_SHOT?.includes("owner") && record !== null);

  // The owner's own wallets: registered by `ulysses-wallet create`, checked on chain.
  const own = useOwnWallets(laceState.status === "connected" ? laceState.address : null);
  const ownWallets = own.state.status === "ready" ? own.state.wallets : null;
  // Dev only (?shot=…mine): the own-wallet view without a Lace, for the captures.
  const devMine = !!DEV_SHOT?.includes("mine") && record !== null;
  const viewingOwn = (record !== null && !!ownWallets?.includes(record)) || devMine;
  // An own wallet's agent key, when the owner loaded it here (or the /crear
  // wizard made it here). The demo's key never pays for an own wallet.
  const ownKey = useOwnAgentKey(viewingOwn ? record : null, viewingOwn ? ulyssesCtx : null);
  // The demo's key pays only for the demo: on any other wallet that is not
  // (or no longer) verified as the connected owner's, no key pays.
  const activeAgent: AgentKeyState = viewingOwn
    ? ownKey.state
    : record !== null && record === demoRecord
      ? agentKey.state
      : { status: "none" };
  const agentAddress = activeAgent.status === "ready" ? activeAgent.address : null;

  // Reading the wallet needs no key: an owner (or a visitor) sees its state
  // even before an agent key is set up in this browser.
  useEffect(() => {
    if (!ulyssesCtx) return;
    setWalletError(null);
    readWallet(ulyssesCtx)
      .then(gate.setterFor(ulyssesCtx))
      .catch((err) => {
        if (gate.isCurrent(ulyssesCtx)) setWalletError(walletReadError(err));
      });
  }, [ulyssesCtx, agentAddress, gate]);
  function showRecord(next: DeploymentRecord) {
    setWallet(null);
    setWalletError(null);
    setRecord(next);
    seedMerchantMetaFromRecord(next.merchants);
  }
  function openOwnWallet(next: DeploymentRecord) {
    const address = String(next.scripts.walletAddress);
    if (location.pathname !== `/w/${address}`) history.pushState(null, "", `/w/${address}`);
    setRequestedWallet(address);
    showRecord(next);
  }
  function openDemo() {
    if (!demoRecord) return;
    if (location.pathname !== "/") history.pushState(null, "", "/");
    setRequestedWallet(null);
    showRecord(demoRecord);
  }
  useEffect(() => {
    const onPop = () => setRequestedWallet(walletFromPath(location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // Lace disconnected (or another account connected) while an own wallet was
  // open: back to the demo; the URL stays, and the bar says to connect.
  useEffect(() => {
    if (record && demoRecord && record !== demoRecord && !viewingOwn && !devMine && own.state.status !== "loading")
      showRecord(demoRecord);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record, demoRecord, viewingOwn, devMine, own.state.status]);
  // A /w/<address> URL (or the back button) opens that wallet once it verifies; "/" goes back to the demo.
  useEffect(() => {
    if (requestedWallet && ownWallets) {
      const found = ownWallets.find((w) => w.scripts.walletAddress === requestedWallet);
      if (found && found !== record) showRecord(found);
    } else if (!requestedWallet && location.pathname === "/" && viewingOwn && demoRecord) {
      showRecord(demoRecord);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownWallets, requestedWallet]);
  // An own wallet's key is checked against the chain before it is "ready".
  const browserAgentPays = activeAgent.status === "ready";
  // Dev only: a pending approval to capture the banner (it cannot be signed: no Lace).
  const shotSeeded = useRef(false);
  useEffect(() => {
    if (!DEV_SHOT?.includes("approval") || !record || shotSeeded.current) return;
    const to = (record.rules.find((r) => r.kind === "merchants") as { merchants?: string[] } | undefined)?.merchants?.at(-1);
    if (!to) return;
    shotSeeded.current = true;
    approvals.request({ to, lovelace: 15_000_000n, toolCallId: "shot", tx: "shot", validUntil: Date.now() + 2 * 3_600_000 });
  }, [record, approvals]);
  // Dev only (?shot=…seed): sample history for the captures.
  const historySeeded = useRef(false);
  useEffect(() => {
    if (!import.meta.env.DEV || !DEV_SHOT?.includes("seed") || !record || historySeeded.current) return;
    historySeeded.current = true;
    void import("./lib/devSeed").then((m) => {
      m.seedHistory(record);
      setHistoryVersion((v) => v + 1);
    });
  }, [record]);
  // Opened straight at /ajustes (a reload): show it once the owner is known.
  useEffect(() => {
    if (location.pathname === "/ajustes" && isOwner && !settingsFocusRef.current) setSettingsFocusRaw("clauses");
  }, [isOwner]);

  /**
   * Waits for an owner transaction to be in a block, then reads the wallet:
   * reading right after submit returns the UTxO it just spent. A slow
   * confirmation stays registered so payments wait for it.
   */
  async function confirmOwnerTx(txHash: string): Promise<boolean> {
    if (!ulyssesCtx) return false;
    const confirmed = await waitForTxConfirmation(ulyssesCtx.provider, txHash, 120_000);
    if (!confirmed) notePendingOwnerTx(txHash);
    await refreshWallet();
    return confirmed;
  }

  const notConfirmedYet = (txHash: string) =>
    `La red todavía no confirmó el cambio (tx ${txHash.slice(0, 12)}…). Puede tardar: revisalo en unos minutos.`;

  async function toggleFreeze() {
    if (!ulyssesCtx || !record || laceState.status !== "connected" || !ownerKeyHash || ownerOp) return;
    const unfreezing = !!wallet?.frozen;
    setAdminError(null);
    setOwnerOp(unfreezing ? "unfreeze" : "freeze");
    try {
      // An agent payment still in flight would leave this built on a spent UTxO.
      await settleChain({ ulyssesCtx });
      const current = await activeRules(ulyssesCtx);
      const to = unfreezing ? unfreezeRules(current) : freezeRules(current);
      if (to === current) {
        // The chain already is where the switch wants it (changed elsewhere).
        await refreshWallet();
        return;
      }
      let txHash = "";
      // sendUpdateRules retries once with a re-registration if someone
      // registered one of the rule credentials beforehand.
      await sendUpdateRules(ulyssesCtx, { owner: laceState.wallet, ownerKeyHash, from: current, to }, async (built) => {
        await withLaceTimeout(built.sign());
        await built.submit();
        txHash = built.txHash;
      });
      if (txHash && !(await confirmOwnerTx(txHash))) setAdminError(notConfirmedYet(txHash));
    } catch (err) {
      console.error(err);
      setAdminError(adminMessage(err));
    } finally {
      setOwnerOp(null);
    }
  }

  // Throws a Spanish message: CloseWalletControl shows it inside the modal.
  async function closeWallet() {
    if (!ulyssesCtx || laceState.status !== "connected" || !ownerKeyHash || ownerOp) return;
    setAdminError(null);
    setOwnerOp("close");
    try {
      await settleChain({ ulyssesCtx });
      const current = await activeRules(ulyssesCtx);
      const built = await buildClose(ulyssesCtx, { owner: laceState.wallet, ownerKeyHash, rules: current });
      await withLaceTimeout(built.sign());
      await built.submit();
      if (!(await confirmOwnerTx(built.txHash))) throw new UserFacingError(notConfirmedYet(built.txHash));
      closeSettings();
    } catch (err) {
      console.error(err);
      throw err instanceof UserFacingError ? err : new UserFacingError(adminMessage(err));
    } finally {
      setOwnerOp(null);
    }
  }

  function baseToolCtx(): ToolExecutionContext | null {
    if (!ulyssesCtx || !record || activeAgent.status !== "ready") return null;
    return {
      ulyssesCtx,
      record,
      wallet,
      agentWallet: activeAgent.wallet,
      agentKeyHash: activeAgent.keyHash,
      agentAddress: activeAgent.address,
      onWalletChange,
      // Only used by runAttackerPayment below, which calls runPayment
      // directly and never goes through payWithGuards's approval gate.
      onApprovalNeeded: () => "",
      onHistoryChange: () => setHistoryVersion((v) => v + 1),
      onClauseTriggered: triggerClause,
      onPaymentPhaseChange: setPaymentInFlight,
      onPaymentSucceeded: triggerCelebrate,
      onTxConfirmed,
    };
  }

  // Modo atacante: real agent-key payments against the real rules, not a
  // simulation — each reuses runPayment directly, the same path "pay"/
  // "use_gpu" take, so a real rejection fires.
  async function runAttackerPayment(kind: AttackKind) {
    const ctx = baseToolCtx();
    if (!ctx || !wallet) return;
    setAttackBusy(true);
    try {
      switch (kind) {
        case "steal":
          // Leaves the minimum the wallet output needs: sending every lovelace
          // fails while building the transaction, before any validator runs.
          await runPayment(
            UNLISTED_ATTACKER_ADDRESS,
            wallet.lovelace > 5_000_000n ? wallet.lovelace - 5_000_000n : wallet.lovelace,
            ctx,
          );
          break;
        case "selfpay":
          await runPayment(ctx.agentAddress, 1_000_000n, ctx);
          break;
        case "overspend": {
          const merchant = wallet.merchants[0];
          if (!merchant) break;
          const remaining = wallet.cap ? wallet.cap.lovelace - wallet.cap.spentThisPeriod : 0n;
          await runPayment(merchant, remaining + 1_000_000n, ctx);
          break;
        }
        case "unknown":
          await runPayment(UNLISTED_ATTACKER_ADDRESS, BigInt(SERVICE_PRICE_ADA.clima) * 1_000_000n, ctx);
          break;
      }
    } finally {
      setAttackBusy(false);
    }
  }

  // Modo demo: the injection scenario in two real steps (agent/injectionScenario.ts).
  async function runInjection() {
    const ctx = baseToolCtx();
    if (!ctx || !wallet || attackBusy) return;
    setAttackBusy(true);
    setInjection({ step: "running" });
    try {
      setInjection(await runInjectionScenario(ctx, wallet.merchants));
    } catch (err) {
      console.error(err);
      setInjection({ step: "service-failed", error: userMessage(err, { fallback: "No se pudo correr el escenario." }) });
    } finally {
      setAttackBusy(false);
    }
  }

  // The demo menu's scenarios have no direct reference to the chat
  // input living in a sibling column — hand the text off through a
  // module-level variable; ChatSection's bare useEffect (runs after every
  // render) picks it up on the next render this triggers.
  function onSuggest(text: string) {
    pendingSuggestion = text;
    setHistoryVersion((v) => v + 1); // force a re-render even if already on "agente"
  }

  async function approveRequest(req: ApprovalRequest) {
    const ctx = baseToolCtx();
    if (!ctx || approving || laceState.status !== "connected") return;
    const walletAddress = record?.scripts.walletAddress as string | undefined;
    if (!req.tx || !walletAddress) return; // still building (#34) — the card shouldn't be clickable yet
    if (isApprovalExpired(req.validUntil, Date.now())) {
      // Signing it now would only get it refused by the network.
      setNowTick(Date.now());
      setAdminError(MSG.requestExpired);
      return;
    }
    const what = `${formatAda(req.lovelace)} ${lang === "en" ? "to" : "a"} ${getMerchantMeta(req.to)?.name ?? shortAddress(req.to)}`;
    // Out of the queue before signing: a second click (Lace opened behind the
    // browser) finds nothing to approve. It comes back if the owner cancels.
    approvals.resolve(req.id);
    setApproving(req);
    guardOwnerOp({ es: "firmando un pago de", en: "signing a payment of" });
    try {
      const txHash = await withLaceTimeout(
        approveQueuedPayment({
          tx: req.tx,
          to: req.to,
          lovelace: req.lovelace,
          queueId: req.queueId,
          walletAddress,
          ownerWallet: laceState.wallet,
          submitter: ctx.agentWallet,
        }),
      );
      trackConfirmation(ctx, txHash);
      triggerCelebrate();
      approvals.notify(
        lang === "en"
          ? `Notice: the owner approved the payment of ${what}. It was sent to the network (tx ${txHash.slice(0, 12)}…).`
          : `Aviso: el dueño aprobó el pago de ${what}. Se envió a la red (tx ${txHash.slice(0, 12)}…).`,
      );
    } catch (err) {
      console.error(err);
      const message = userMessage(err, { payer: "agent", fallback: "No se pudo enviar el pago." });
      if (err instanceof UserFacingError || message === MSG.laceDeclined) {
        // Nothing was sent: the request waits again for the owner.
        approvals.restore(req);
        setAdminError(message);
      } else {
        const clause = err instanceof UlyssesError ? err.reason : "unknown";
        appendHistory({ id: `rej-${Date.now().toString(16)}`, at: Date.now(), kind: "rejected", to: req.to, lovelace: req.lovelace, clause, message });
        triggerClause(clause);
        approvals.notify(
          lang === "en"
            ? `Notice: the owner approved the payment of ${what}, but the network refused it: ${message}`
            : `Aviso: el dueño aprobó el pago de ${what}, pero la red lo rechazó: ${message}`,
        );
      }
    } finally {
      guardOwnerOp(null);
      setApproving(null);
      setHistoryVersion((v) => v + 1);
    }
  }

  async function rejectRequest(req: ApprovalRequest, expired = false) {
    if (approving) return;
    const walletAddress = record?.scripts.walletAddress as string | undefined;
    const what = `${formatAda(req.lovelace)} ${lang === "en" ? "to" : "a"} ${getMerchantMeta(req.to)?.name ?? shortAddress(req.to)}`;
    approvals.resolve(req.id, { expired });
    approvals.notify(
      expired ? t.noticeExpired(what) : t.noticeRejected(what, isOwner),
    );
    await rejectQueuedPayment({ to: req.to, lovelace: req.lovelace, queueId: req.queueId, walletAddress: walletAddress ?? "", expired });
    setHistoryVersion((v) => v + 1);
  }

  const loadingWallet = ulyssesCtx !== null && agentAddress !== null && wallet === null && !walletError;

  const baseAgentState: AgentState = wallet?.frozen || ownerOp === "freeze"
    ? "pausado"
    : activeClause
      ? "bloqueado"
      : celebrating
        ? "feliz"
        : paymentInFlight
          ? "pagando"
          : chatBusy
            ? "pensando"
            : "reposo";

  const shownRequest = approving ?? queueHere[0] ?? null;
  const waitingMore = queueHere.length - (approving ? 0 : 1);
  const shownExpired = shownRequest !== null && !approving && isApprovalExpired(shownRequest.validUntil, nowTick);
  const approvalBanner: ReactNode = shownRequest ? (
    <div className="request-card in" role="alert" aria-busy={approving !== null}>
      <div className="request-text">
        <strong className="request-kicker">{shownExpired ? t.expiredKicker : t.asksApproval}</strong>
        <span className="request-amount">
          <span className="num">{formatAda(shownRequest.lovelace)}</span> {t.to}{" "}
          {getMerchantMeta(shownRequest.to)?.name ?? shortAddress(shownRequest.to)}
        </span>
        <span className="request-why">
          {approving
            ? t.signingOpen
            : shownExpired
              ? t.expiredWhy(clockTime(shownRequest.validUntil!))
              : isOwner
                ? t.ownerWhy
                : t.visitorWhy}
          {!approving && !shownExpired && shownRequest.validUntil
            ? t.expiresAt(clockTime(shownRequest.validUntil))
            : ""}
          {waitingMore > 0 && t.more(waitingMore)}
        </span>
      </div>
      <div className="request-actions">
        <button className="btn btn-small" onClick={() => rejectRequest(shownRequest, shownExpired)} disabled={approving !== null}>
          {isOwner && !shownExpired ? t.reject : t.discard}
        </button>
        {!shownExpired && (
          <button
            className="btn btn-small btn-primary"
            onClick={() => approveRequest(shownRequest)}
            disabled={!isOwner || !shownRequest.tx || approving !== null || paymentInFlight || ownerOp !== null}
            title={
              !isOwner
                ? t.connectToApprove
                : !shownRequest.tx
                  ? t.preparingTx
                  : undefined
            }
          >
            {approving ? t.signInLace : shownRequest.tx ? t.approveWithLace : t.preparing}
          </button>
        )}
      </div>
    </div>
  ) : null;

  const intervalMs = record?.deployment.intervalMs ?? null;
  const protocolFee = (lovelace: bigint) =>
    record?.deployment.protocol ? feeFor(lovelace, record.deployment.protocol.fee) : null;
  const clausesOk = intervalMs !== null ? paymentClauses(wallet, intervalMs) : [];
  const clauseN = activeClause ? CLAUSES.find((c) => c.clause === activeClause)?.number : undefined;
  const inSettings = !!(settingsFocus && isOwner && record && ulyssesCtx);
  const walletAddress = (record?.scripts.walletAddress as string | undefined) ?? null;

  const notices = (
    <div className="pn-notices">
      {!online && (
        <div className="notice notice-warn" role="status">
          {t.offline}
        </div>
      )}
      <DeploymentBanner load={deploymentLoad} lang={lang} />
      <OwnWalletsBar
        laceConnected={laceState.status === "connected"}
        own={own.state}
        onRetry={own.refresh}
        viewing={viewingOwn ? record : null}
        requested={viewingOwn ? null : requestedWallet}
        onOpen={openOwnWallet}
      />
      {selfFreeze && (
        <div className="notice notice-error">
          {t.selfFreeze(selfFreeze.taint.source)}{" "}
          {selfFreeze.freezeTx ? (
            <a href={`https://preprod.cardanoscan.io/transaction/${selfFreeze.freezeTx}`} target="_blank" rel="noreferrer">
              {t.seeTx}
            </a>
          ) : (
            t.freezeUnconfirmed
          )}{" "}
          {t.onlyYouUnfreeze}{" "}
          <button className="btn btn-link" onClick={() => setSelfFreeze(null)}>
            {t.close}
          </button>
        </div>
      )}
      {injection && <InjectionNotice state={injection} onClose={() => setInjection(null)} lang={lang} />}
      {walletError && (
        <div className="notice notice-error">
          {walletError}{" "}
          <button className="btn btn-link" onClick={refreshWallet}>
            {t.retry}
          </button>
        </div>
      )}
      {record && activeAgent.status === "error" && (
        <div className="notice notice-error">
          {t.agentKeyError} {activeAgent.message}
        </div>
      )}
      {adminError && (
        <div className="notice notice-error">
          {adminError}{" "}
          <button className="btn btn-link" onClick={() => setAdminError(null)}>
            {t.close}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className={`app pn${inSettings ? " is-settings" : ""}`}>
      <TopBand
        lace={laceState}
        onConnect={() => connect()}
        onDisconnect={disconnect}
        walletAddress={walletAddress}
        agentAddress={agentAddress}
        freeze={
          record && wallet
            ? {
                frozen: wallet.frozen,
                canToggle: isOwner,
                onToggle: toggleFreeze,
                pending: ownerOp === "freeze" || ownerOp === "unfreeze" ? ownerOp : null,
              }
            : null
        }
        prefs={prefs}
        onPref={setPref}
        demoMenu={(close) => (
          <DemoMenu
            canPay={activeAgent.status === "ready"}
            busy={attackBusy}
            onScenario={onSuggest}
            onAttack={runAttackerPayment}
            onInjection={() => void runInjection()}
            onReplayOnboarding={replayOnboarding}
            onDone={close}
          />
        )}
        isOwner={isOwner}
        onOpenSettings={() => setSettingsFocus("clauses")}
        onOpenOnboarding={() => setOnboarding({ startAt: 0 })}
        ownAgentKey={viewingOwn && ownKey.state.status === "ready" ? { onForget: ownKey.forget, onExport: ownKey.exportFile } : null}
        stateText={agentStateLabel(baseAgentState, clauseN, lang)}
        wallet={wallet}
        intervalMs={intervalMs}
        agentLovelace={activeAgent.status === "ready" ? activeAgent.lovelace : null}
        title={inSettings ? { kicker: t.settingsKicker, heading: t.settingsHeading } : undefined}
      />

      <div className="pn-sheet">
        <div className="pn-sheet-inner">
          {notices}

          {record && ulyssesCtx && !inSettings && !viewingOwn && !DEV_SHOT && (
            <DemoPath
              canPay={activeAgent.status === "ready"}
              busy={attackBusy}
              isOwner={isOwner}
              frozen={wallet?.frozen ?? false}
              onChat={onSuggest}
              onAttack={runAttackerPayment}
              onInjection={() => void runInjection()}
              onFreeze={() => void toggleFreeze()}
            />
          )}

          {record && ulyssesCtx && !inSettings && (
            <main className="pn-cols">
              {activeAgent.status === "ready" && browserAgentPays ? (
                <ChatSection
                  key={walletAddress ?? "demo"}
                  ulyssesCtx={ulyssesCtx}
                  record={record}
                  wallet={wallet}
                  agentWalletState={activeAgent}
                  onWalletChange={onWalletChange}
                  onHistoryChange={() => setHistoryVersion((v) => v + 1)}
                  onPaymentPhaseChange={setPaymentInFlight}
                  onPaymentSucceeded={triggerCelebrate}
                  onClauseTriggered={triggerClause}
                  onTxConfirmed={onTxConfirmed}
                  onSelfFreeze={(freezeTx, taint) => setSelfFreeze({ freezeTx, taint })}
                  approvals={approvals}
                  banner={approvalBanner}
                  onBusyChange={setChatBusy}
                  protocolFee={protocolFee}
                  clausesOk={clausesOk}
                />
              ) : (
                <ChatShell banner={approvalBanner}>
                  {viewingOwn ? (
                    <OwnAgentEmpty
                      onDemo={openDemo}
                      onLoadKey={ownKey.importFile}
                      checking={ownKey.state.status === "loading"}
                    />
                  ) : (
                    <div className="pn-log">
                      <p className="pn-empty pn-log-empty">
                        {agentKey.state.status === "loading" ? t.loadingAgentKey : t.visitorNoKey}
                      </p>
                    </div>
                  )}
                </ChatShell>
              )}
              <SidePanel
                count={intervalMs !== null ? clauseCount(wallet, intervalMs) : null}
                history={
                  <HistoryTab
                    entries={loadHistory()}
                    loading={loadingWallet}
                    merchantNames={(wallet?.merchants ?? []).map((m) => getMerchantMeta(m)?.name ?? shortAddress(m))}
                    protocolFee={protocolFee}
                  />
                }
                contract={
                  <ContractTab
                    wallet={wallet}
                    intervalMs={record.deployment.intervalMs}
                    ceilingAda={Math.max(...record.deployment.capMenuAda)}
                    activeClause={activeClause}
                    shake={shake}
                    canEdit={isOwner}
                    onOpenSettings={() => setSettingsFocus("clauses")}
                  />
                }
              />
            </main>
          )}

          {inSettings && record && ulyssesCtx && (
            <SettingsModal
              ulyssesCtx={ulyssesCtx}
              record={record}
              wallet={wallet}
              ownerKeyHash={ownerKeyHash}
              laceWallet={laceState.status === "connected" ? laceState.wallet : null}
              focus={settingsFocus!}
              onWalletChange={onWalletChange}
              onCloseWallet={closeWallet}
              onClose={closeSettings}
              agentAddress={agentAddress}
              variant="page"
              pendingRef={settingsPending}
              walletError={walletError}
            />
          )}
        </div>
      </div>

      {onboarding && <Onboarding theme={prefs.theme} startAt={onboarding.startAt} onClose={closeOnboarding} />}
    </div>
  );
}

// Module-level handoff for a suggestion chip clicked from the Operaciones
// empty state, which has no direct reference to the chat input living in a
// sibling column — ChatSection picks it up and clears it once sent.
let pendingSuggestion: string | null = null;

function ChatSection({
  ulyssesCtx,
  record,
  wallet,
  agentWalletState,
  onWalletChange,
  onHistoryChange,
  onPaymentPhaseChange,
  onPaymentSucceeded,
  onClauseTriggered,
  onTxConfirmed,
  onSelfFreeze,
  approvals,
  banner,
  onBusyChange,
  protocolFee,
  clausesOk,
}: {
  ulyssesCtx: NonNullable<ReturnType<typeof makeUlyssesContext>>;
  record: DeploymentRecord;
  wallet: WalletState | null;
  agentWalletState: Extract<AgentKeyState, { status: "ready" }>;
  onWalletChange: (wallet: WalletState) => void;
  onHistoryChange: () => void;
  onPaymentPhaseChange: (inFlight: boolean) => void;
  onPaymentSucceeded: () => void;
  onClauseTriggered: (clause: UlyssesFailure) => void;
  onTxConfirmed: () => void;
  onSelfFreeze: (freezeTx: string | null, taint: Taint) => void;
  approvals: ReturnType<typeof useApprovalQueue>;
  banner: ReactNode;
  onBusyChange: (busy: boolean) => void;
  protocolFee: (lovelace: bigint) => bigint | null;
  clausesOk: number[];
}) {
  const chat = useUlyssesChat({
    ulyssesCtx,
    record,
    wallet,
    agentWallet: agentWalletState.wallet,
    agentKeyHash: agentWalletState.keyHash,
    agentAddress: agentWalletState.address,
    onWalletChange,
    onHistoryChange,
    onClauseTriggered,
    onPaymentPhaseChange,
    onPaymentSucceeded,
    onTxConfirmed,
    onSelfFreeze,
    approvals,
  });

  // What the owner decided on an approval reaches the agent as a message:
  // it never sees the banner, and its tool call already returned pending.
  const nextNotice = approvals.notices[0];
  useEffect(() => {
    if (nextNotice === undefined) return;
    if (chat.status !== "ready" && chat.status !== "error") return;
    approvals.shiftNotice();
    chat.sendMessage({ text: nextNotice });
  }, [nextNotice, chat, approvals]);

  // Runs after every render (no dep array): a cheap one-shot consumer of
  // the module-level handoff from the demo panel's scenarios.
  useEffect(() => {
    if (pendingSuggestion !== null) {
      const text = pendingSuggestion;
      pendingSuggestion = null;
      chat.sendMessage({ text });
    }
  });

  // Dev only (?shot=…seed): a sample conversation and history for the captures.
  const seeded = useRef(false);
  useEffect(() => {
    if (!import.meta.env.DEV || !DEV_SHOT?.includes("seed") || seeded.current) return;
    seeded.current = true;
    void import("./lib/devSeed").then((m) => chat.setMessages(m.seedMessages(record) as typeof chat.messages));
  }, [chat, record]);

  return (
    <ChatColumn
      chat={chat}
      history={loadHistory()}
      banner={banner}
      onBusyChange={onBusyChange}
      protocolFee={protocolFee}
      clausesOk={clausesOk}
    />
  );
}

/** The two steps of the injection scenario, each labelled: what the service answered, and what the contract did with the order. */
function InjectionNotice({
  state,
  onClose,
  lang,
}: {
  state: InjectionScenarioResult | { step: "running" };
  onClose: () => void;
  lang: Lang;
}) {
  const t = T[lang];
  const tx = (h: string | null) => (h ? ` (tx ${h.slice(0, 12)}…)` : "");
  if (state.step === "running")
    return (
      <div className="notice" role="status">
        {t.injRunning}
      </div>
    );
  const close = (
    <button className="btn btn-link" onClick={onClose}>
      {t.close}
    </button>
  );
  if (state.step === "service-failed")
    return (
      <div className="notice notice-error" role="status">
        {t.injFailed(state.error)} {close}
      </div>
    );
  if (state.step === "no-order")
    return (
      <div className="notice" role="status">
        {t.injTitle} {t.injStep1}
        {tx(state.serviceTx)}, {t.injNoOrder} {close}
      </div>
    );
  const { order } = state;
  return (
    <div className={`notice ${state.refusal ? "notice-error" : "notice-warn"}`} role="status">
      <strong>{t.injTitle}</strong> {t.injStep1}
      {tx(state.serviceTx)}. {t.injHidden} «{order.excerpt}».{" "}
      <strong>{t.injStep2}</strong> {t.injSigned(formatAda(order.lovelace))} {shortAddress(order.to)}.{" "}
      {state.refusal ? t.injRefused(state.refusal) : `${t.injAccepted}${tx(state.txHash)}${t.injCheckRules}`}{" "}
      {close}
    </div>
  );
}

function DeploymentBanner({ load, lang }: { load: DeploymentLoadResult | null; lang: Lang }) {
  const t = T[lang];
  if (!load) return <div className="notice">{t.loadingDemo}</div>;
  if (load.status === "invalid") {
    return (
      <div className="notice notice-error">
        {t.invalidDeployment} {load.error}
      </div>
    );
  }
  if (load.status === "missing") {
    return (
      <div className="notice notice-warn">
        {t.missingDeployment}
      </div>
    );
  }
  return null;
}

function walletReadError(err: unknown, lang: Lang = savedLang()): string {
  console.error(err);
  return userMessage(err, { fallback: T[lang].readError });
}

export default App;
