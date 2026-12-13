import { useState } from "react";
import type { LaceConnectionState } from "../wallet/useLaceWallet";
import { formatAda, shortAddress } from "../lib/format";
import { useLang } from "../lib/lang";

const T = {
  es: {
    copied: "Copiada",
    copy: "Copiar la dirección de la wallet:",
    copiedLow: "copiada",
    wallet: "Wallet",
    connect: "Conectar Lace",
    installTitle: "Para firmar como dueño hace falta Lace",
    install: "Instalar Lace",
    connecting: "Conectando…",
    wrongTitle: "Abrí Lace y cambiá la red a preprod; después volvé a conectar.",
    wrong: "Lace en otra red",
    retry: "Reintentar Lace",
    connectedTitle: "Dueño conectado con Lace:",
    owner: "Dueño",
  },
  en: {
    copied: "Copied",
    copy: "Copy the wallet address:",
    copiedLow: "copied",
    wallet: "Wallet",
    connect: "Connect Lace",
    installTitle: "Lace is needed to sign as the owner",
    install: "Install Lace",
    connecting: "Connecting…",
    wrongTitle: "Open Lace and switch the network to preprod, then connect again.",
    wrong: "Lace on another network",
    retry: "Retry Lace",
    connectedTitle: "Owner connected with Lace:",
    owner: "Owner",
  },
} as const;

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
  const t = T[useLang().lang];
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
          title={copied ? t.copied : `${t.copy} ${walletAddress}`}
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
          <span className="seg-label">{t.wallet}</span>
          <span className="mono">{copied ? t.copiedLow : shortAddress(walletAddress)}</span>
        </button>
      )}

      <LaceSegment state={state} onConnect={onConnect} />
    </div>
  );
}

function LaceSegment({ state, onConnect }: { state: LaceConnectionState; onConnect: () => void }) {
  const t = T[useLang().lang];
  switch (state.status) {
    case "idle":
      return (
        <button className="seg seg-action" onClick={onConnect}>
          {t.connect}
        </button>
      );
    case "unavailable":
      return (
        <a className="seg seg-muted" href="https://www.lace.io" target="_blank" rel="noreferrer" title={t.installTitle}>
          {t.install}
        </a>
      );
    case "connecting":
      return <span className="seg seg-muted">{t.connecting}</span>;
    case "wrong-network":
      return (
        <span className="seg seg-bad" title={t.wrongTitle}>
          {t.wrong}
        </span>
      );
    case "error":
      return (
        <button className="seg seg-bad" onClick={onConnect} title={state.message}>
          {t.retry}
        </button>
      );
    case "connected":
      return (
        <span className="seg seg-lace" title={`${t.connectedTitle} ${state.address}`}>
          <span className="seg-label">{t.owner}</span>
          <span className="mono">{shortAddress(state.address)}</span>
          <span className="seg-dim num">{formatAda(state.lovelace)}</span>
        </span>
      );
  }
}
