import { useEffect, useMemo, useState } from "react";
import { queueClient, readWallet, viewTx, type TxView, type WalletState } from "ulysses-off-chain";
import { useLaceWallet } from "../wallet/useLaceWallet";
import { loadDemoDeployment, type DeploymentRecord } from "../ulysses/deployment";
import { makeUlyssesContext } from "../ulysses/context";
import { getChainProvider } from "../ulysses/provider";
import { servicesBaseUrl } from "../agent/executeUlyssesTool";
import { approveQueuedPayment, rejectQueuedPayment } from "../agent/approvalActions";
import { formatAda, shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";
import { WalletConnect } from "./WalletConnect";
import { clockTime, isApprovalExpired, validUntilFromSlot } from "../lib/approvalExpiry";
import { MSG, userMessage } from "../lib/userMessage";
import type { ApprovalRoute } from "./approvalRoute";
import "../App.css";
import "../theme-cards.css";
import "../create/create.css";

type Loaded =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; tx: string; queueId?: string; note?: string; view: TxView };

export function ApprovalPage({ route }: { route: ApprovalRoute }) {
  const { state: laceState, connect } = useLaceWallet();
  const [record, setRecord] = useState<DeploymentRecord | null>(null);
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"approved" | "rejected" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    loadDemoDeployment().then((r) => {
      if (r.status === "ok") setRecord(r.record);
    });
  }, []);

  const ulyssesCtx = useMemo(() => (record ? makeUlyssesContext(record) : null), [record]);

  useEffect(() => {
    if (!ulyssesCtx) return;
    readWallet(ulyssesCtx).then(setWallet).catch(() => {});
  }, [ulyssesCtx]);

  const demoAddress = (record?.scripts.walletAddress as string | undefined) ?? null;
  // A CLI/MCP link names its wallet (#wallet=…&tx=…): it may be one of the
  // owner's own, not the demo. Its outputs and the queue are that wallet's,
  // and the demo's budget is not shown for it.
  const walletAddress = route.kind === "fragment" ? route.wallet : demoAddress;
  const isDemoWallet = walletAddress !== null && walletAddress === demoAddress;

  useEffect(() => {
    if (route.kind === "id" && !walletAddress) return; // the record hasn't loaded yet
    let cancelled = false;
    (async () => {
      try {
        let tx: string;
        let queueId: string | undefined;
        let note: string | undefined;
        if (route.kind === "id") {
          const req = await queueClient(servicesBaseUrl()).getRequest(walletAddress!, route.id);
          tx = req.tx;
          queueId = req.id;
          note = req.note;
        } else {
          tx = route.tx;
        }
        const view = await viewTx(tx);
        if (!cancelled) setLoaded({ status: "ready", tx, queueId, note, view });
      } catch (err) {
        if (!cancelled) {
          setLoaded({
            status: "error",
            message: userMessage(err, { fallback: "No se pudo leer este pedido: puede que haya vencido o que ya se haya usado. Pedile al agente que lo arme de nuevo." }),
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [route, walletAddress]);

  // What this transaction actually pays, decoded from its bytes — never
  // from the agent's own note. Anything not going back to the wallet's own
  // script address (its change/datum output) is a real destination.
  const payments = useMemo(() => {
    if (loaded.status !== "ready" || !walletAddress) return [];
    // Only the demo address (from our own deployment record) is trusted to
    // hide an output: a wallet named in the link could be forged to hide one.
    const hidden = isDemoWallet ? walletAddress : null;
    return loaded.view.outputs.filter((o) => !o.hasDatum && o.address !== hidden);
  }, [loaded, walletAddress, isDemoWallet]);
  const totalLovelace = payments.reduce((sum, o) => sum + o.lovelace, 0n);

  // Until when the prepared transaction holds, from its own TTL.
  const validUntil = loaded.status === "ready" ? validUntilFromSlot(loaded.view.validUntilSlot) : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (validUntil === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, [validUntil]);
  const expired = isApprovalExpired(validUntil, now);

  async function approve() {
    if (loaded.status !== "ready" || laceState.status !== "connected" || !walletAddress || payments.length === 0) return;
    if (isApprovalExpired(validUntil, Date.now())) {
      setNow(Date.now());
      setActionError(MSG.requestExpired);
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await approveQueuedPayment({
        tx: loaded.tx,
        to: payments[0]!.address,
        lovelace: totalLovelace,
        queueId: loaded.queueId,
        walletAddress,
        ownerWallet: laceState.wallet,
        submitter: getChainProvider(),
      });
      setDone("approved");
    } catch (err) {
      console.error(err);
      setActionError(userMessage(err, { payer: "agent", fallback: "No se pudo firmar o enviar con Lace." }));
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    if (loaded.status !== "ready" || !walletAddress || payments.length === 0) return;
    setBusy(true);
    setActionError(null);
    try {
      await rejectQueuedPayment({ to: payments[0]!.address, lovelace: totalLovelace, queueId: loaded.queueId, walletAddress });
      setDone("rejected");
    } catch (err) {
      console.error(err);
      setActionError(userMessage(err, { fallback: "No se pudo rechazar el pedido." }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app">
      <header className="app-header glass">
        <a className="brand" href="/" title="Volver a la demo">
          <img className="brand-logo" src="/brand/ulysses-256.png" alt="" width={44} height={44} />
          <div>
            <h1>Aprobación pendiente</h1>
            <span className="brand-tag">Lo que firmás es lo que decodificamos de la transacción, no lo que dice el agente</span>
          </div>
        </a>
        <div className="app-header-right">
          <WalletConnect state={laceState} onConnect={connect} walletAddress={walletAddress} />
        </div>
      </header>

      <div className="notices">
        {!record && <div className="notice">Cargando la wallet de demo…</div>}
      </div>

      <main className="cw">
        <section className="cw-card glass">
          {loaded.status === "loading" && <p>Decodificando la transacción…</p>}
          {loaded.status === "error" && <p className="notice notice-error">{loaded.message}</p>}

          {loaded.status === "ready" && done === null && (
            <>
              {payments.length === 0 ? (
                <p className="notice notice-warn">
                  Esta transacción no le paga a nadie fuera de la wallet (probablemente un cambio de reglas). Este
                  visor todavía no decodifica ese tipo de pedido — revisalo con la CLI o el servidor MCP antes de
                  firmarlo.
                </p>
              ) : (
                <>
                  <strong className="request-kicker">{expired ? "El pedido venció" : "El agente pide tu aprobación"}</strong>
                  <ul className="gates" style={{ marginTop: 12 }}>
                    {payments.map((o, i) => (
                      <li key={i} className="gate">
                        <div className="gate-body">
                          <span className="gate-title">
                            <span className="num">{formatAda(o.lovelace)}</span> a{" "}
                            {getMerchantMeta(o.address)?.name ?? shortAddress(o.address)}
                          </span>
                          <span className="gate-param mono">{o.address}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {isDemoWallet && wallet?.cap && (
                    <p className="small muted">
                      Tope del período: {formatAda(wallet.cap.spentThisPeriod)} gastado de {formatAda(wallet.cap.lovelace)} — después
                      de esto quedarían {formatAda(wallet.cap.lovelace - wallet.cap.spentThisPeriod - totalLovelace)}.
                    </p>
                  )}
                  <p className="small muted">Comisión de red: {formatAda(loaded.view.fee)}.</p>
                  {validUntil !== null &&
                    (expired ? (
                      <div className="notice notice-warn">
                        La transacción valía hasta las {clockTime(validUntil)} y ya no se puede firmar. Descartala; si el pago
                        sigue haciendo falta, pedile al agente que lo arme de nuevo.
                      </div>
                    ) : (
                      <p className="small muted">
                        Vence a las {clockTime(validUntil)} (hora local): después hay que pedirlo de nuevo.
                      </p>
                    ))}
                  {loaded.note && (
                    <div className="notice notice-warn">
                      <strong>El agente dice (no verificado):</strong> {loaded.note}
                    </div>
                  )}
                  {actionError && <div className="notice notice-error">{actionError}</div>}
                  <div className="request-actions" style={{ marginTop: 16 }}>
                    <button className="btn btn-small" disabled={busy} onClick={reject}>
                      {expired ? "Descartar" : "Rechazar"}
                    </button>
                    {!expired && (
                      <button
                        className="btn btn-small btn-primary"
                        disabled={busy || laceState.status !== "connected"}
                        onClick={approve}
                        title={laceState.status !== "connected" ? "Conectá Lace como dueño para aprobar." : undefined}
                      >
                        Aprobar con Lace
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}

          {done === "approved" && <p className="notice">Aprobado y enviado. Ya podés cerrar esta página.</p>}
          {done === "rejected" && <p className="notice">Rechazado. Ya podés cerrar esta página.</p>}
        </section>
      </main>
    </div>
  );
}
