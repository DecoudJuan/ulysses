import type { DeploymentRecord } from "../ulysses/deployment";
import type { OwnWalletsState } from "../ulysses/useOwnWallets";
import { shortAddress } from "../lib/format";

const addressOf = (r: DeploymentRecord) => String(r.scripts.walletAddress);

/**
 * Under the header: the owner's own wallets (made with `ulysses-wallet
 * create`), next to the demo every visitor sees.
 */
export function OwnWalletsBar({
  laceConnected,
  own,
  viewing,
  requested,
  onOpen,
  onDemo,
}: {
  laceConnected: boolean;
  own: OwnWalletsState;
  /** The wallet on screen when it is one of the owner's; null on the demo. */
  viewing: DeploymentRecord | null;
  /** The wallet a /w/<address> URL asks for. */
  requested: string | null;
  onOpen: (record: DeploymentRecord) => void;
  onDemo: () => void;
}) {
  if (viewing) {
    return (
      <div className="notice own-wallets">
        Estás en tu wallet <span className="mono">{shortAddress(addressOf(viewing))}</span>. Tu agente paga desde el
        cliente MCP de tu computadora; acá cambiás las reglas, aprobás pagos y la congelás.{" "}
        <button className="btn btn-link" onClick={onDemo}>
          Ver la demo
        </button>
      </div>
    );
  }

  if (requested && !laceConnected) {
    return (
      <div className="notice notice-warn own-wallets">
        Para abrir la wallet <span className="mono">{shortAddress(requested)}</span>, conectá el Lace que la creó. Mientras
        tanto ves la demo.
      </div>
    );
  }

  if (!laceConnected) return null;
  if (own.status === "loading") return <div className="notice own-wallets">Buscando tus wallets…</div>;
  if (own.status === "error") {
    return <div className="notice own-wallets">No pudimos buscar tus wallets ahora. Seguís viendo la demo.</div>;
  }
  if (own.status !== "ready") return null;

  if (requested && !own.wallets.some((w) => addressOf(w) === requested)) {
    return (
      <div className="notice notice-warn own-wallets">
        No encontramos la wallet <span className="mono">{shortAddress(requested)}</span> entre las de este Lace. Si la
        acabás de crear, esperá un minuto y recargá la página.
      </div>
    );
  }

  if (own.wallets.length === 0) {
    return (
      <div className="notice own-wallets">
        Este Lace todavía no tiene una wallet propia. <a href="/crear">Crear mi wallet</a>
      </div>
    );
  }

  return (
    <div className="notice own-wallets">
      {own.wallets.length === 1 ? "Tenés una wallet propia." : `Tenés ${own.wallets.length} wallets propias.`}{" "}
      {own.wallets.map((w) => (
        <button key={addressOf(w)} className="btn btn-link" onClick={() => onOpen(w)}>
          Abrir <span className="mono">{shortAddress(addressOf(w))}</span>
        </button>
      ))}{" "}
      <a href="/crear">Crear otra</a>
    </div>
  );
}
