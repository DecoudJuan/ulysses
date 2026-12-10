import { Copy } from "lucide-react";
import type { LaceConnectionState } from "../wallet/useLaceWallet";
import { formatAda, shortAddress } from "../lib/format";

export function WalletConnect({
  state,
  onConnect,
}: {
  state: LaceConnectionState;
  onConnect: () => void;
}) {
  switch (state.status) {
    case "idle":
      return (
        <button className="btn btn-primary" onClick={onConnect}>
          Conectar Lace
        </button>
      );
    case "unavailable":
      return (
        <div className="notice notice-warn">
          No encontramos Lace instalada en este navegador. Instalala desde{" "}
          <a href="https://www.lace.io" target="_blank" rel="noreferrer">
            lace.io
          </a>{" "}
          para firmar como dueño.
        </div>
      );
    case "connecting":
      return <div className="notice">Conectando con Lace…</div>;
    case "wrong-network":
      return (
        <div className="notice notice-error">
          Lace está en la red {state.networkId === 1 ? "mainnet" : `#${state.networkId}`}.
          Ulysses corre en preprod: abrí Lace, cambiá la red a preprod (networkId 0) en su
          configuración, y volvé a conectar.
        </div>
      );
    case "error":
      return (
        <div className="notice notice-error">
          No se pudo conectar: {state.message}{" "}
          <button className="btn btn-link" onClick={onConnect}>
            Reintentar
          </button>
        </div>
      );
    case "connected":
      return (
        <div className="wallet-connected">
          <span className="network-badge">preprod</span>
          <span className="pill">{shortAddress(state.address)}</span>
          <button
            className="icon-btn"
            aria-label="Copiar dirección"
            title="Copiar dirección"
            onClick={() => navigator.clipboard?.writeText(state.address).catch(() => {})}
          >
            <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <span className="muted">{formatAda(state.lovelace)}</span>
          <span className="muted small">
            <span className="status-dot" aria-hidden="true" /> Lace conectada
          </span>
        </div>
      );
  }
}
