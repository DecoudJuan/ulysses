import { useState } from "react";
import type { LaceConnectionState } from "../wallet/useLaceWallet";
import { formatAda, shortAddress } from "../lib/format";

/**
 * The header's status strip, as in the approved prototype: network, the
 * agent's smart wallet, and the owner's Lace, in one segmented well.
 */
export function WalletConnect({
  state,
  onConnect,
  walletAddress,
}: {
  state: LaceConnectionState;
  onConnect: () => void;
  walletAddress: string | null;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="status-strip well">
      <span className="seg seg-net">
        <span className="live-dot" aria-hidden="true" />
        Preprod
      </span>

      {walletAddress && (
        <button
          className="seg seg-wallet"
          title={copied ? "Copiada" : `Copiar la dirección de la wallet: ${walletAddress}`}
          onClick={() =>
            navigator.clipboard
              ?.writeText(walletAddress)
              .then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              })
              .catch(() => {})
          }
        >
          <span className="seg-label">Wallet</span>
          <span className="mono">{copied ? "copiada" : shortAddress(walletAddress)}</span>
        </button>
      )}

      <LaceSegment state={state} onConnect={onConnect} />
    </div>
  );
}

function LaceSegment({ state, onConnect }: { state: LaceConnectionState; onConnect: () => void }) {
  switch (state.status) {
    case "idle":
      return (
        <button className="seg seg-action" onClick={onConnect}>
          Conectar Lace
        </button>
      );
    case "unavailable":
      return (
        <a className="seg seg-muted" href="https://www.lace.io" target="_blank" rel="noreferrer" title="Para firmar como dueño hace falta Lace">
          Instalar Lace
        </a>
      );
    case "connecting":
      return <span className="seg seg-muted">Conectando…</span>;
    case "wrong-network":
      return (
        <span className="seg seg-bad" title="Abrí Lace y cambiá la red a preprod; después volvé a conectar.">
          Lace en otra red
        </span>
      );
    case "error":
      return (
        <button className="seg seg-bad" onClick={onConnect} title={state.message}>
          Reintentar Lace
        </button>
      );
    case "connected":
      return (
        <span className="seg seg-lace" title={`Dueño conectado con Lace: ${state.address}`}>
          <span className="seg-label">Dueño</span>
          <span className="mono">{shortAddress(state.address)}</span>
          <span className="seg-dim num">{formatAda(state.lovelace)}</span>
        </span>
      );
  }
}
