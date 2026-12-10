import { useEffect, useMemo, useState } from "react";
import { deserializeAddress } from "@meshsdk/core";
import { buildClose, buildUpdateRules, UlyssesError, activeRules, readWallet, type WalletState, type UlyssesFailure } from "ulysses-off-chain";
import "./App.css";
import { useLaceWallet } from "./wallet/useLaceWallet";
import { useAgentKey, type AgentKeyState } from "./wallet/useAgentKey";
import { loadDemoDeployment, type DeploymentLoadResult, type DeploymentRecord } from "./ulysses/deployment";
import { makeUlyssesContext } from "./ulysses/context";
import { freezeRules, unfreezeRules } from "./ulysses/rules";
import { seedMerchantMetaFromRecord } from "./lib/merchantMeta";
import { WalletConnect } from "./components/WalletConnect";
import { AllowanceCard } from "./components/AllowanceCard";
import { ContractColumn } from "./components/ContractColumn";
import { ChatColumn } from "./components/ChatColumn";
import { HistoryColumn } from "./components/HistoryColumn";
import { ApprovalBanner } from "./components/ApprovalBanner";
import { SettingsModal } from "./components/SettingsModal";
import { CloseWalletControl } from "./components/CloseWalletControl";
import { loadHistory, appendHistory, updateHistory } from "./lib/history";
import { waitForTxConfirmation } from "./ulysses/waitForTx";
import { useApprovalQueue } from "./agent/useApprovalQueue";
import { useUlyssesChat } from "./agent/useUlyssesChat";
import { buildBigPayment, trackConfirmation } from "./agent/executeUlyssesTool";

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
  const [activeClause, setActiveClause] = useState<UlyssesFailure | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [, setHistoryVersion] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

  const triggerClause = (clause: UlyssesFailure) => {
    setActiveClause(clause);
    window.setTimeout(() => setActiveClause((c) => (c === clause ? null : c)), 4000);
  };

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
    readWallet(ulyssesCtx).then(setWallet).catch(() => undefined);
  }, [ulyssesCtx, agentAddress]);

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

  async function refreshWallet() {
    if (!ulyssesCtx) return;
    setWallet(await readWallet(ulyssesCtx));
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
      setAdminError(
        explain(err, "No se pudo cerrar la wallet."),
      );
    }
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>Ulysses</h1>
        <WalletConnect state={laceState} onConnect={connect} />
      </header>

      <DeploymentBanner load={deploymentLoad} />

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
              await refreshWallet();
            } catch (err) {
              const clause = err instanceof UlyssesError ? err.reason : "unknown";
              const message = err instanceof UlyssesError ? err.message : err instanceof Error ? err.message : "Error.";
              triggerClause(clause);
              appendHistory({
                id: `rej-${Date.now().toString(16)}`,
                at: Date.now(),
                kind: "rejected",
                to: req.to,
                lovelace: req.lovelace,
                clause,
                message,
              });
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
        <main className="columns">
          <ContractColumn
            wallet={wallet}
            activeClause={activeClause}
            canAdminister={isOwner}
            onToggleFreeze={toggleFreeze}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          {agentKey.state.status === "ready" ? (
            <ChatSection
              ulyssesCtx={ulyssesCtx}
              record={record}
              wallet={wallet}
              agentWalletState={agentKey.state}
              onWalletChange={setWallet}
              onHistoryChange={() => setHistoryVersion((v) => v + 1)}
              onClauseTriggered={triggerClause}
              approvals={approvals}
            />
          ) : (
            <ChatColumnPlaceholder />
          )}
          <aside className="column side-column">
            <AllowanceCard wallet={wallet} />
            {isOwner && (
              <CloseWalletControl onClose={closeWallet} />
            )}
            <HistoryColumn entries={loadHistory()} />
          </aside>
        </main>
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

function ChatSection({
  ulyssesCtx,
  record,
  wallet,
  agentWalletState,
  onWalletChange,
  onHistoryChange,
  onClauseTriggered,
  approvals,
}: {
  ulyssesCtx: NonNullable<ReturnType<typeof makeUlyssesContext>>;
  record: DeploymentRecord;
  wallet: WalletState | null;
  agentWalletState: Extract<AgentKeyState, { status: "ready" }>;
  onWalletChange: (wallet: WalletState) => void;
  onHistoryChange: () => void;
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
    approvals,
  });
  return <ChatColumn chat={chat} />;
}

function ChatColumnPlaceholder() {
  return (
    <section className="column chat-column">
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
