import { useEffect, useMemo, useState } from "react";
import { deserializeAddress } from "@meshsdk/core";
import {
  buildClose,
  sendUpdateRules,
  UlyssesError,
  activeRules,
  readWallet,
  type Taint,
  type UlyssesFailure,
  type WalletState,
} from "ulysses-off-chain";
import "./App.css";
import { useLaceWallet } from "./wallet/useLaceWallet";
import { useAgentKey, type AgentKeyState } from "./wallet/useAgentKey";
import { loadDemoDeployment, type DeploymentLoadResult, type DeploymentRecord } from "./ulysses/deployment";
import { makeUlyssesContext } from "./ulysses/context";
import { freezeRules, unfreezeRules } from "./ulysses/rules";
import { UNLISTED_ATTACKER_ADDRESS, SERVICE_PRICE_ADA } from "./ulysses/demoServices";
import { getMerchantMeta, seedMerchantMetaFromRecord } from "./lib/merchantMeta";
import { formatAda, shortAddress } from "./lib/format";
import { WalletConnect } from "./components/WalletConnect";
import { ChatColumn, ChatShell } from "./components/ChatColumn";
import { AgentCard } from "./components/AgentCard";
import { AppearancePanel } from "./components/AppearancePanel";
import { usePrefs } from "./lib/prefs";
import { CLAUSES } from "./lib/clauses";
import { ContractCard, type EditSection } from "./components/ContractCard";
import { DebugPanel } from "./components/DebugPanel";
import { HistoryColumn } from "./components/HistoryColumn";
import { SettingsModal } from "./components/SettingsModal";
import { FreezeToggle } from "./components/FreezeToggle";
import type { AttackKind } from "./components/DebugPanel";
import { loadHistory, appendHistory, updateHistory } from "./lib/history";
import { waitForTxConfirmation } from "./ulysses/waitForTx";
import { useApprovalQueue, type ApprovalRequest } from "./agent/useApprovalQueue";
import { useUlyssesChat } from "./agent/useUlyssesChat";
import { approveQueuedPayment, rejectQueuedPayment } from "./agent/approvalActions";
import { runPayment, trackConfirmation, type ToolExecutionContext } from "./agent/executeUlyssesTool";
import type { AgentState } from "./components/AgentDotMatrix";
import type { ReactNode } from "react";


/**
 * An error with what is behind it: the library's message says a transaction
 * was refused, and the reason the network gave is in its `cause` chain.
 */
function explain(err: unknown, fallback: string): string {
  console.error(err);
  const parts: string[] = [];
  for (let e: unknown = err; e instanceof Error && parts.length < 5; e = (e as { cause?: unknown }).cause) {
    const text = e.message.trim();
    if (text && !parts.includes(text)) parts.push(text.length > 600 ? text.slice(0, 600) + "…" : text);
  }
  return parts.length ? parts.join(" — ") : fallback;
}

function App() {
  const { state: laceState, connect } = useLaceWallet();
  const agentKey = useAgentKey();
  const approvals = useApprovalQueue();
  const [deploymentLoad, setDeploymentLoad] = useState<DeploymentLoadResult | null>(null);
  const [record, setRecord] = useState<DeploymentRecord | null>(null);
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [, setHistoryVersion] = useState(0);
  const [settingsFocus, setSettingsFocus] = useState<EditSection | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [paymentInFlight, setPaymentInFlight] = useState(false);
  const [activeClause, setActiveClause] = useState<UlyssesFailure | null>(null);
  const [shake, setShake] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [attackBusy, setAttackBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const { prefs, set: setPref } = usePrefs();
  // #38: the agent froze itself after an address traced to external data.
  const [selfFreeze, setSelfFreeze] = useState<{ freezeTx: string | null; taint: Taint } | null>(null);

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
        setRecord(result.record);
        seedMerchantMetaFromRecord(result.record.merchants);
      }
    });
  }, []);

  // Memoized: makeUlyssesContext returns a fresh object each call, which would
  // otherwise retrigger every effect keyed on it on every render.
  const ulyssesCtx = useMemo(() => (record ? makeUlyssesContext(record) : null), [record]);
  const agentAddress = agentKey.state.status === "ready" ? agentKey.state.address : null;

  // Reading the wallet needs no key: an owner (or a visitor) sees its state
  // even before an agent key is set up in this browser.
  useEffect(() => {
    if (!ulyssesCtx) return;
    setWalletError(null);
    readWallet(ulyssesCtx)
      .then(setWallet)
      .catch((err) => setWalletError(err instanceof Error ? err.message : "No pudimos leer la red."));
  }, [ulyssesCtx, agentAddress]);

  // When the period ends the budget renews: read the wallet again a moment
  // after, so "used" and the countdown restart instead of sitting at zero.
  const periodEnd = wallet?.cap?.periodEnd ?? null;
  useEffect(() => {
    if (!ulyssesCtx || periodEnd === null) return;
    const wait = Math.max(1_000, periodEnd - Date.now() + 1_500);
    const id = window.setTimeout(() => {
      readWallet(ulyssesCtx)
        .then(setWallet)
        .catch(() => {});
    }, wait);
    return () => window.clearTimeout(id);
  }, [ulyssesCtx, periodEnd]);

  async function refreshWallet() {
    if (!ulyssesCtx) return;
    try {
      setWallet(await readWallet(ulyssesCtx));
      setWalletError(null);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : "No pudimos leer la red.");
    }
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

  const isOwner = ownerKeyHash !== null && record !== null && record.deployment.owners.includes(ownerKeyHash);

  if (!online) {
    return <FullScreenNotice title="Sin conexión">Reconectate a internet para usar Ulysses.</FullScreenNotice>;
  }

  async function toggleFreeze() {
    if (!ulyssesCtx || !record || laceState.status !== "connected" || !ownerKeyHash) return;
    setAdminError(null);
    try {
      const current = await activeRules(ulyssesCtx);
      const to = wallet?.frozen ? unfreezeRules(current) : freezeRules(current);
      // sendUpdateRules retries once with a re-registration if someone
      // registered one of the rule credentials beforehand.
      await sendUpdateRules(ulyssesCtx, { owner: laceState.wallet, ownerKeyHash, from: current, to }, async (built) => {
        await built.sign();
        await built.submit();
      });
      await refreshWallet();
    } catch (err) {
      setAdminError(explain(err, "No se pudo firmar con Lace."));
    }
  }

  async function closeWallet() {
    if (!ulyssesCtx || laceState.status !== "connected" || !ownerKeyHash) return;
    setAdminError(null);
    try {
      const current = await activeRules(ulyssesCtx);
      const built = await buildClose(ulyssesCtx, { owner: laceState.wallet, ownerKeyHash, rules: current });
      await built.sign();
      await built.submit();
      await refreshWallet();
    } catch (err) {
      setAdminError(explain(err, "No se pudo cerrar la wallet."));
    }
  }

  function baseToolCtx(): ToolExecutionContext | null {
    if (!ulyssesCtx || !record || agentKey.state.status !== "ready") return null;
    return {
      ulyssesCtx,
      record,
      wallet,
      agentWallet: agentKey.state.wallet,
      agentKeyHash: agentKey.state.keyHash,
      agentAddress: agentKey.state.address,
      onWalletChange: setWallet,
      // Only used by runAttackerPayment below, which calls runPayment
      // directly and never goes through payWithGuards's approval gate.
      onApprovalNeeded: () => "",
      onHistoryChange: () => setHistoryVersion((v) => v + 1),
      onClauseTriggered: triggerClause,
      onPaymentPhaseChange: setPaymentInFlight,
      onPaymentSucceeded: triggerCelebrate,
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
          await runPayment(UNLISTED_ATTACKER_ADDRESS, wallet.lovelace, ctx);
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

  // Operaciones' empty-state chips have no direct reference to the chat
  // input living in a sibling column — hand the text off through a
  // module-level variable; ChatSection's bare useEffect (runs after every
  // render) picks it up on the next render this triggers.
  function onSuggest(text: string) {
    pendingSuggestion = text;
    setHistoryVersion((v) => v + 1); // force a re-render even if already on "agente"
  }

  async function approveRequest(req: ApprovalRequest) {
    if (laceState.status !== "connected" || agentKey.state.status !== "ready") return;
    const walletAddress = record?.scripts.walletAddress as string | undefined;
    if (!req.tx || !walletAddress) return; // still building (#34) — the card shouldn't be clickable yet
    try {
      const txHash = await approveQueuedPayment({
        tx: req.tx,
        to: req.to,
        lovelace: req.lovelace,
        queueId: req.queueId,
        walletAddress,
        ownerWallet: laceState.wallet,
        submitter: agentKey.state.wallet,
      });
      trackConfirmation(
        {
          ulyssesCtx: ulyssesCtx!,
          record: record!,
          wallet,
          agentWallet: agentKey.state.wallet,
          agentKeyHash: agentKey.state.keyHash,
          agentAddress: agentKey.state.address,
          onWalletChange: setWallet,
          onApprovalNeeded: () => "",
          onHistoryChange: () => setHistoryVersion((v) => v + 1),
        },
        txHash,
      );
      triggerCelebrate();
      await refreshWallet();
    } catch (err) {
      const clause = err instanceof UlyssesError ? err.reason : "unknown";
      const message = err instanceof UlyssesError ? err.message : err instanceof Error ? err.message : "Error.";
      appendHistory({ id: `rej-${Date.now().toString(16)}`, at: Date.now(), kind: "rejected", to: req.to, lovelace: req.lovelace, clause, message });
      triggerClause(clause);
    } finally {
      approvals.resolve(req.id);
      setHistoryVersion((v) => v + 1);
    }
  }

  async function rejectRequest(req: ApprovalRequest) {
    const walletAddress = record?.scripts.walletAddress as string | undefined;
    await rejectQueuedPayment({ to: req.to, lovelace: req.lovelace, queueId: req.queueId, walletAddress: walletAddress ?? "" });
    approvals.resolve(req.id);
    setHistoryVersion((v) => v + 1);
  }

  const loadingWallet = ulyssesCtx !== null && agentAddress !== null && wallet === null && !walletError;

  const baseAgentState: AgentState = wallet?.frozen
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

  const approvalBanner: ReactNode =
    approvals.queue.length > 0 ? (
      <div className="request-card in" role="alert">
        <div className="request-text">
          <strong className="request-kicker">El agente pide tu aprobación</strong>
          <span className="request-amount">
            <span className="num">{formatAda(approvals.queue[0].lovelace)}</span> a{" "}
            {getMerchantMeta(approvals.queue[0].to)?.name ?? shortAddress(approvals.queue[0].to)}
          </span>
          <span className="request-why">
            Pasa el monto que puede pagar solo. Sin tu firma, el contrato no lo deja salir.
            {approvals.queue.length > 1 && ` Hay ${approvals.queue.length - 1} pedidos más en espera.`}
          </span>
        </div>
        <div className="request-actions">
          <button className="btn btn-small" onClick={() => rejectRequest(approvals.queue[0])}>
            Rechazar
          </button>
          <button
            className="btn btn-small btn-primary"
            onClick={() => approveRequest(approvals.queue[0])}
            disabled={!isOwner || !approvals.queue[0].tx}
            title={
              !isOwner
                ? "Conectá Lace como dueño para aprobar"
                : !approvals.queue[0].tx
                  ? "Preparando la transacción…"
                  : undefined
            }
          >
            {approvals.queue[0].tx ? "Aprobar con Lace" : "Preparando…"}
          </button>
        </div>
      </div>
    ) : null;

  return (
    <div className="app">
      <header className="app-header glass">
        <a className="brand" href="https://ulysses-wallet.pages.dev/" title="Inicio">
          <img className="brand-logo" src="/brand/ulysses-256.png" alt="" width={44} height={44} />
          <div>
            <h1>Ulysses</h1>
            <span className="brand-tag">El contrato que tu agente no puede romper</span>
          </div>
        </a>
        <div className="app-header-right">
          <WalletConnect
            state={laceState}
            onConnect={() => connect()}
            walletAddress={(record?.scripts.walletAddress as string | undefined) ?? null}
          />
          {record && wallet && <FreezeToggle frozen={wallet.frozen} canToggle={isOwner} onToggle={toggleFreeze} />}
          <AppearancePanel prefs={prefs} onChange={setPref} />
          <DebugPanel
            canPay={agentKey.state.status === "ready"}
            busy={attackBusy}
            onScenario={onSuggest}
            onAttack={runAttackerPayment}
          />
        </div>
      </header>

      <div className="notices">
        {record && !isOwner && (
          <p className="visitor-note">
            {laceState.status === "connected"
              ? "Tu Lace no es dueña de esta wallet: podés mirar y usar el agente, pero no cambiar las reglas ni congelarla."
              : "Estás viendo la wallet de demo como visitante: el agente paga solo, dentro de las reglas. Para cambiarlas o congelarla, conectá Lace con una llave de dueño."}
          </p>
        )}
        <DeploymentBanner load={deploymentLoad} />
        {selfFreeze && (
          <div className="notice notice-error">
            El agente se congeló a sí mismo: intentó pagar una dirección que apareció en datos de {selfFreeze.taint.source},
            no en tu lista de comercios.{" "}
            {selfFreeze.freezeTx ? (
              <a href={`https://preprod.cardanoscan.io/transaction/${selfFreeze.freezeTx}`} target="_blank" rel="noreferrer">
                Ver la transacción
              </a>
            ) : (
              "No se pudo confirmar el congelamiento en la cadena."
            )}{" "}
            Solo vos podés descongelarlo con Lace.{" "}
            <button className="btn btn-link" onClick={() => setSelfFreeze(null)}>
              Cerrar
            </button>
          </div>
        )}
        {walletError && (
          <div className="notice notice-error">
            No pudimos leer la red: {walletError}{" "}
            <button className="btn btn-link" onClick={refreshWallet}>
              Reintentar
            </button>
          </div>
        )}
        {record && agentKey.state.status === "error" && (
          <div className="notice notice-error">Error con la llave del agente: {agentKey.state.message}</div>
        )}
        {adminError && (
          <div className="notice notice-error">
            {adminError}{" "}
            <button className="btn btn-link" onClick={() => setAdminError(null)}>
              Cerrar
            </button>
          </div>
        )}
      </div>

      {record && ulyssesCtx && (
        <main className="columns layout-b">
          <div className="col-left">
            <AgentCard
              agentState={baseAgentState}
              wallet={wallet}
              agentLovelace={agentKey.state.status === "ready" ? agentKey.state.lovelace : null}
              look={prefs.agent}
              walletAddress={(record.scripts.walletAddress as string | undefined) ?? ""}
              perLabel={record.deployment.intervalMs === 3_600_000 ? "por hora" : "por período"}
              clauseN={activeClause ? CLAUSES.find((c) => c.clause === activeClause)?.number : undefined}
            />
            <ContractCard
              wallet={wallet}
              intervalMs={record.deployment.intervalMs}
              ceilingAda={Math.max(...record.deployment.capMenuAda)}
              activeClause={activeClause}
              shake={shake}
              canEdit={isOwner}
              onOpenSettings={() => setSettingsFocus("clauses")}
            />
          </div>
          {agentKey.state.status === "ready" ? (
            <ChatSection
              ulyssesCtx={ulyssesCtx}
              record={record}
              wallet={wallet}
              agentWalletState={agentKey.state}
              onWalletChange={setWallet}
              onHistoryChange={() => setHistoryVersion((v) => v + 1)}
              onPaymentPhaseChange={setPaymentInFlight}
              onPaymentSucceeded={triggerCelebrate}
              onClauseTriggered={triggerClause}
              onSelfFreeze={(freezeTx, taint) => setSelfFreeze({ freezeTx, taint })}
              approvals={approvals}
              banner={approvalBanner}
              onBusyChange={setChatBusy}
            />
          ) : (
            <ChatShell>
              <div className="chat-log">
                <div className="log-empty">
                  <p>
                    {agentKey.state.status === "loading"
                      ? "Cargando la llave del agente…"
                      : "Este navegador no tiene la llave del agente. Las reglas y el historial se leen igual de la cadena."}
                  </p>
                </div>
              </div>
            </ChatShell>
          )}
          <HistoryColumn entries={loadHistory()} loading={loadingWallet} />
        </main>
      )}

      {settingsFocus && isOwner && record && ulyssesCtx && (
        <SettingsModal
          ulyssesCtx={ulyssesCtx}
          record={record}
          wallet={wallet}
          ownerKeyHash={ownerKeyHash}
          laceWallet={laceState.status === "connected" ? laceState.wallet : null}
          focus={settingsFocus}
          onWalletChange={setWallet}
          onCloseWallet={closeWallet}
          onClose={() => setSettingsFocus(null)}
        />
      )}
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
  onSelfFreeze,
  approvals,
  banner,
  onBusyChange,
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
  onSelfFreeze: (freezeTx: string | null, taint: Taint) => void;
  approvals: ReturnType<typeof useApprovalQueue>;
  banner: ReactNode;
  onBusyChange: (busy: boolean) => void;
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
    onSelfFreeze,
    approvals,
  });

  // Runs after every render (no dep array): a cheap one-shot consumer of
  // the module-level handoff from the demo panel's scenarios.
  useEffect(() => {
    if (pendingSuggestion !== null) {
      const text = pendingSuggestion;
      pendingSuggestion = null;
      chat.sendMessage({ text });
    }
  });

  return <ChatColumn chat={chat} history={loadHistory()} banner={banner} onBusyChange={onBusyChange} />;
}

function DeploymentBanner({ load }: { load: DeploymentLoadResult | null }) {
  if (!load) return <div className="notice">Cargando wallet de demo…</div>;
  if (load.status === "invalid") {
    return (
      <div className="notice notice-error">
        deployments/preprod.json no pasó la validación: {load.error}
      </div>
    );
  }
  if (load.status === "missing") {
    return (
      <div className="notice notice-warn">
        Todavía no hay wallet de demo publicada (deployments/preprod.json no existe). Avisale a Juan o esperá a
        que la publique.
      </div>
    );
  }
  return null;
}

function FullScreenNotice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="full-screen-notice">
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}

export default App;
