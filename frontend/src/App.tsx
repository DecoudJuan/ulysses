import { useEffect, useState } from "react";
import { resolvePaymentKeyHash } from "@meshsdk/core";
import "./App.css";
import { useLaceWallet } from "./wallet/useLaceWallet";
import { useAgentKey } from "./wallet/useAgentKey";
import { loadDemoDeployment, type DeploymentLoadResult } from "./leash/deployment";
import { exampleDeployment } from "./leash/exampleDeployment";
import { leash } from "./leash";
import { getChainProvider } from "./leash/provider";
import type { LeashDeployment, RejectionClause, WalletState } from "./leash/types";
import { WalletConnect } from "./components/WalletConnect";
import { AllowanceCard } from "./components/AllowanceCard";
import { ContractColumn } from "./components/ContractColumn";
import { ChatColumn } from "./components/ChatColumn";
import { HistoryColumn } from "./components/HistoryColumn";
import { ApprovalBanner } from "./components/ApprovalBanner";
import { SettingsModal } from "./components/SettingsModal";
import { loadHistory, appendHistory } from "./lib/history";
import { useApprovalQueue } from "./agent/useApprovalQueue";
import { useLeashChat } from "./agent/useLeashChat";
import { runPayment } from "./agent/executeLeashTool";
import { signAndSubmitAsOwner } from "./wallet/ownerSign";
import type { AgentKeyState } from "./wallet/useAgentKey";

type DeploymentSource = "demo" | "example" | null;

function App() {
  const { state: laceState, connect } = useLaceWallet();
  const agentKey = useAgentKey();
  const approvals = useApprovalQueue();
  const [deploymentLoad, setDeploymentLoad] = useState<DeploymentLoadResult | null>(null);
  const [deployment, setDeployment] = useState<LeashDeployment | null>(null);
  const [source, setSource] = useState<DeploymentSource>(null);
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [activeClause, setActiveClause] = useState<RejectionClause | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [, setHistoryVersion] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [freezeError, setFreezeError] = useState<string | null>(null);

  const triggerClause = (clause: RejectionClause) => {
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
        setDeployment(result.deployment);
        setSource("demo");
      }
    });
  }, []);

  const agentAddress = agentKey.state.status === "ready" ? agentKey.state.address : null;

  useEffect(() => {
    if (!deployment || !agentAddress) return;
    leash.readWallet(getChainProvider(), deployment, agentAddress).then(setWallet);
  }, [deployment, agentAddress]);

  const isOwner =
    laceState.status === "connected" &&
    deployment !== null &&
    (() => {
      try {
        return deployment.owners.includes(resolvePaymentKeyHash(laceState.address));
      } catch {
        return false;
      }
    })();

  if (!online) {
    return <FullScreenNotice title="Sin conexión">Reconectate a internet para usar Leash.</FullScreenNotice>;
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>Leash</h1>
        <WalletConnect state={laceState} onConnect={connect} />
      </header>

      {!deployment && (
        <DeploymentBanner load={deploymentLoad} onUseExample={() => {
          setDeployment(exampleDeployment);
          setSource("example");
        }} />
      )}

      {source === "example" && (
        <div className="notice notice-warn">
          Mostrando datos de ejemplo (no hay deployment real todavía) — no es la demo del jurado.
        </div>
      )}

      {deployment && agentKey.state.status !== "ready" && (
        <div className="notice">
          {agentKey.state.status === "loading" && "Cargando la llave del agente…"}
          {agentKey.state.status === "none" && "No hay llave del agente configurada todavía."}
          {agentKey.state.status === "error" && `Error con la llave del agente: ${agentKey.state.message}`}
        </div>
      )}

      {deployment && agentKey.state.status === "ready" && agentKey.state.seededFromEnv && (
        <div className="notice notice-warn">
          Llave del agente cargada desde .env.local para desarrollo — vive en localStorage del navegador, sólo
          para esta demo.{" "}
          <button className="btn btn-link" onClick={agentKey.clearKey}>
            Borrar llave
          </button>
        </div>
      )}

      {deployment && (
        <ApprovalBanner
          queue={approvals.queue}
          onApprove={async (req) => {
            if (agentKey.state.status !== "ready") return;
            await runPayment(req.to, req.lovelace, {
              deployment,
              wallet,
              agentWallet: agentKey.state.wallet,
              agentAddress: agentKey.state.address,
              onWalletChange: setWallet,
              onApprovalNeeded: () => {},
              onClauseTriggered: triggerClause,
            });
            approvals.resolve(req.id);
            setHistoryVersion((v) => v + 1);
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

      {freezeError && <div className="notice notice-error">{freezeError}</div>}

      {deployment && (
        <main className="columns">
          <ContractColumn
            wallet={wallet}
            activeClause={activeClause}
            canAdminister={isOwner}
            onToggleFreeze={async () => {
              if (!deployment || laceState.status !== "connected") return;
              setFreezeError(null);
              try {
                const unsignedTx = await leash.buildUpdateRulesTx(getChainProvider(), deployment, {
                  ownerAddress: laceState.address,
                  freeze: !wallet?.frozen,
                });
                await signAndSubmitAsOwner(laceState.wallet, unsignedTx);
                const fresh = await leash.readWallet(getChainProvider(), deployment, deployment.walletAddress);
                setWallet(fresh);
              } catch (err) {
                setFreezeError(err instanceof Error ? err.message : "No se pudo firmar con Lace.");
              }
            }}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          {deployment && agentKey.state.status === "ready" ? (
            <ChatSection
              deployment={deployment}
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
            <HistoryColumn entries={loadHistory()} />
          </aside>
        </main>
      )}

      {settingsOpen && deployment && (
        <SettingsModal
          deployment={deployment}
          wallet={wallet}
          laceWallet={laceState.status === "connected" ? laceState.wallet : null}
          onWalletChange={setWallet}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

function ChatSection({
  deployment,
  wallet,
  agentWalletState,
  onWalletChange,
  onHistoryChange,
  onClauseTriggered,
  approvals,
}: {
  deployment: LeashDeployment;
  wallet: WalletState | null;
  agentWalletState: Extract<AgentKeyState, { status: "ready" }>;
  onWalletChange: (wallet: WalletState) => void;
  onHistoryChange: () => void;
  onClauseTriggered: (clause: RejectionClause) => void;
  approvals: ReturnType<typeof useApprovalQueue>;
}) {
  const chat = useLeashChat({
    deployment,
    wallet,
    agentWallet: agentWalletState.wallet,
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

function DeploymentBanner({
  load,
  onUseExample,
}: {
  load: DeploymentLoadResult | null;
  onUseExample: () => void;
}) {
  if (!load) return <div className="notice">Cargando wallet de demo…</div>;
  if (load.status === "invalid") {
    return (
      <div className="notice notice-error">
        deployments/preprod.json no pasó la validación: {load.error}
      </div>
    );
  }
  return (
    <div className="notice notice-warn">
      Todavía no hay wallet de demo publicada (deployments/preprod.json no existe).{" "}
      <button className="btn btn-link" onClick={onUseExample}>
        Usar datos de ejemplo mientras tanto
      </button>
    </div>
  );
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
