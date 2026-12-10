import { useEffect, useMemo, useState } from "react";
import { deserializeAddress } from "@meshsdk/core";
import { buildClose, buildUpdateRules, UlyssesError, activeRules, readWallet, type UlyssesFailure, type WalletState } from "ulysses-off-chain";
import "./App.css";
import { useLaceWallet } from "./wallet/useLaceWallet";
import { useAgentKey, type AgentKeyState } from "./wallet/useAgentKey";
import { loadDemoDeployment, type DeploymentLoadResult, type DeploymentRecord } from "./ulysses/deployment";
import { makeUlyssesContext } from "./ulysses/context";
import { freezeRules, unfreezeRules } from "./ulysses/rules";
import { UNLISTED_ATTACKER_ADDRESS, SERVICE_PRICE_ADA } from "./ulysses/demoServices";
import { seedMerchantMetaFromRecord } from "./lib/merchantMeta";
import { WalletConnect } from "./components/WalletConnect";
import { ContractColumn } from "./components/ContractColumn";
import { ChatColumn } from "./components/ChatColumn";
import { HistoryColumn } from "./components/HistoryColumn";
import { AllowanceCard } from "./components/AllowanceCard";
import { ApprovalBanner } from "./components/ApprovalBanner";
import { SettingsModal } from "./components/SettingsModal";
import { FreezeToggle } from "./components/FreezeToggle";
import type { AttackKind } from "./components/AttackerPanel";
import { loadHistory, appendHistory, updateHistory } from "./lib/history";
import { waitForTxConfirmation } from "./ulysses/waitForTx";
import { useApprovalQueue } from "./agent/useApprovalQueue";
import { useUlyssesChat } from "./agent/useUlyssesChat";
import { buildBigPayment, runPayment, trackConfirmation, type ToolExecutionContext } from "./agent/executeUlyssesTool";
import type { AgentState } from "./components/AgentDotMatrix";

type MobileColumn = "agente" | "operaciones" | "contrato";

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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [paymentInFlight, setPaymentInFlight] = useState(false);
  const [activeClause, setActiveClause] = useState<UlyssesFailure | null>(null);
  const [shake, setShake] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [attackBusy, setAttackBusy] = useState(false);
  const [mobileColumn, setMobileColumn] = useState<MobileColumn>("agente");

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
      const built = await buildUpdateRules(ulyssesCtx, {
        owner: laceState.wallet,
        ownerKeyHash,
        from: current,
        to,
      });
      await built.sign();
      await built.submit();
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
      onApprovalNeeded: () => {},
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
    setMobileColumn("agente");
    pendingSuggestion = text;
    setHistoryVersion((v) => v + 1); // force a re-render even if already on "agente"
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
          : "reposo";

  return (
    <div className="app">
      <header className="app-header">
        <h1>Ulysses</h1>
        <div className="app-header-right">
          <WalletConnect state={laceState} onConnect={connect} />
          {record && wallet && <FreezeToggle frozen={wallet.frozen} canToggle={isOwner} onToggle={toggleFreeze} />}
        </div>
      </header>

      <DeploymentBanner load={deploymentLoad} />

      {walletError && (
        <div className="notice notice-error">
          No pudimos leer la red: {walletError}{" "}
          <button className="btn btn-link" onClick={refreshWallet}>
            Reintentar
          </button>
        </div>
      )}

      {record && agentKey.state.status !== "ready" && (
        <div className="notice">
          {agentKey.state.status === "loading" && "Cargando la llave del agente…"}
          {agentKey.state.status === "none" && "No hay llave del agente configurada todavía."}
          {agentKey.state.status === "error" && `Error con la llave del agente: ${agentKey.state.message}`}
        </div>
      )}

      {record && agentKey.state.status === "ready" && agentKey.state.seededFromEnv && (
        <div className="notice notice-warn">
          Llave del agente cargada desde .env.local para desarrollo — vive en localStorage del navegador, sólo
          para esta demo.{" "}
          <button className="btn btn-link" onClick={agentKey.clearKey}>
            Borrar llave
          </button>
        </div>
      )}

      {record && ulyssesCtx && agentKey.state.status === "ready" && (
        <ApprovalBanner
          queue={approvals.queue}
          onApprove={async (req) => {
            if (agentKey.state.status !== "ready" || laceState.status !== "connected") return;
            try {
              const built = await buildBigPayment(
                {
                  ulyssesCtx,
                  record,
                  wallet,
                  agentWallet: agentKey.state.wallet,
                  agentKeyHash: agentKey.state.keyHash,
                  agentAddress: agentKey.state.address,
                  onWalletChange: setWallet,
                  onApprovalNeeded: () => {},
                  onClauseTriggered: triggerClause,
                },
                { to: req.to, lovelace: req.lovelace, ownerAddress: laceState.address },
              );
              if (built.missing.length > 0) {
                const cosigned = await laceState.wallet.signTx(built.partialTx, true);
                const txHash = await agentKey.state.wallet.submitTx(cosigned);
                appendHistory({
                  id: txHash,
                  at: Date.now(),
                  kind: "accepted",
                  to: req.to,
                  lovelace: req.lovelace,
                  txHash,
                  confirmation: "sent",
                });
                trackConfirmation(
                  { ulyssesCtx, record, wallet, agentWallet: agentKey.state.wallet, agentKeyHash: agentKey.state.keyHash, agentAddress: agentKey.state.address, onWalletChange: setWallet, onApprovalNeeded: () => {}, onHistoryChange: () => setHistoryVersion((v) => v + 1) },
                  txHash,
                );
              } else {
                await built.submit();
                appendHistory({
                  id: built.txHash,
                  at: Date.now(),
                  kind: "accepted",
                  to: req.to,
                  lovelace: req.lovelace,
                  txHash: built.txHash,
                  confirmation: "sent",
                });
                trackConfirmation(
                  { ulyssesCtx, record, wallet, agentWallet: agentKey.state.wallet, agentKeyHash: agentKey.state.keyHash, agentAddress: agentKey.state.address, onWalletChange: setWallet, onApprovalNeeded: () => {}, onHistoryChange: () => setHistoryVersion((v) => v + 1) },
                  built.txHash,
                );
              }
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
          }}
          onReject={(req) => {
            appendHistory({
              id: `rejowner-${Date.now().toString(16)}`,
              at: Date.now(),
              kind: "rejected-by-owner",
              to: req.to,
              lovelace: req.lovelace,
            });
            approvals.resolve(req.id);
            setHistoryVersion((v) => v + 1);
          }}
        />
      )}

      {adminError && <div className="notice notice-error">{adminError}</div>}

      {record && ulyssesCtx && (
        <>
          <div className="column-tabs">
            {([
              ["agente", "Agente"],
              ["operaciones", "Operaciones"],
              ["contrato", "Contrato"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                className={`btn btn-small btn-tab ${mobileColumn === value ? "btn-tab-active" : ""}`}
                onClick={() => setMobileColumn(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <main className="columns" data-mobile-active={mobileColumn}>
            <div className="agent-row">
              {agentKey.state.status === "ready" ? (
                <ChatSection
                  ulyssesCtx={ulyssesCtx}
                  record={record}
                  wallet={wallet}
                  agentWalletState={agentKey.state}
                  baseAgentState={baseAgentState}
                  onWalletChange={setWallet}
                  onHistoryChange={() => setHistoryVersion((v) => v + 1)}
                  onPaymentPhaseChange={setPaymentInFlight}
                  onPaymentSucceeded={triggerCelebrate}
                  onClauseTriggered={triggerClause}
                  approvals={approvals}
                />
              ) : (
                <ChatColumnPlaceholder />
              )}
              <ContractColumn
                wallet={wallet}
                activeClause={activeClause}
                shake={shake}
                canAdminister={isOwner}
                onOpenSettings={() => setSettingsOpen(true)}
                onClose={closeWallet}
                onAttack={runAttackerPayment}
                attackBusy={attackBusy}
              />
            </div>
            <div className="ops-row">
              <HistoryColumn entries={loadHistory()} loading={loadingWallet} onSuggest={onSuggest} />
              <section className="column" data-column="operaciones" style={{ flex: "1 1 340px" }}>
                <AllowanceCard wallet={wallet} agentLovelace={agentKey.state.status === "ready" ? agentKey.state.lovelace : null} />
              </section>
            </div>
          </main>
        </>
      )}

      {settingsOpen && record && ulyssesCtx && (
        <SettingsModal
          ulyssesCtx={ulyssesCtx}
          record={record}
          wallet={wallet}
          ownerKeyHash={ownerKeyHash}
          laceWallet={laceState.status === "connected" ? laceState.wallet : null}
          onWalletChange={setWallet}
          onClose={() => setSettingsOpen(false)}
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
  baseAgentState,
  onWalletChange,
  onHistoryChange,
  onPaymentPhaseChange,
  onPaymentSucceeded,
  onClauseTriggered,
  approvals,
}: {
  ulyssesCtx: NonNullable<ReturnType<typeof makeUlyssesContext>>;
  record: DeploymentRecord;
  wallet: WalletState | null;
  agentWalletState: Extract<AgentKeyState, { status: "ready" }>;
  baseAgentState: AgentState;
  onWalletChange: (wallet: WalletState) => void;
  onHistoryChange: () => void;
  onPaymentPhaseChange: (inFlight: boolean) => void;
  onPaymentSucceeded: () => void;
  onClauseTriggered: (clause: UlyssesFailure) => void;
  approvals: ReturnType<typeof useApprovalQueue>;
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
    approvals,
  });

  // Runs after every render (no dep array): a cheap one-shot consumer of
  // the module-level handoff from Operaciones' empty-state suggestion chips.
  useEffect(() => {
    if (pendingSuggestion !== null) {
      const text = pendingSuggestion;
      pendingSuggestion = null;
      chat.sendMessage({ text });
    }
  });

  // "pensando" only overrides the idle state — frozen/bloqueado/feliz/pagando
  // from the parent all take precedence over "the model is thinking".
  const agentState: AgentState = baseAgentState === "reposo" && chat.status !== "ready" ? "pensando" : baseAgentState;

  return <ChatColumn chat={chat} history={loadHistory()} agentState={agentState} onSuggest={(t) => chat.sendMessage({ text: t })} />;
}

function ChatColumnPlaceholder() {
  return (
    <section className="column chat-column" data-column="agente">
      <header className="column-header">
        <h2>Agente</h2>
      </header>
      <p className="muted small">Esperando la llave del agente para poder operar.</p>
    </section>
  );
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
