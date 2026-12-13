import type { DeploymentRecord } from "../ulysses/deployment";
import type { OwnWalletsState } from "../ulysses/useOwnWallets";
import { shortAddress } from "../lib/format";
import { useLang } from "../lib/lang";

const T = {
  es: {
    needLaceA: "Para abrir la wallet",
    needLaceB: ", conectá el Lace que la creó. Mientras tanto ves la demo.",
    loading: "Buscando tus wallets…",
    failed: "No pudimos buscar tus wallets ahora. Seguís viendo la demo.",
    retry: "Reintentar",
    notFoundA: "No encontramos la wallet",
    notFoundB: "entre las de este Lace. Si la acabás de crear, esperá un minuto y recargá la página.",
    none: "Este Lace todavía no tiene una wallet propia.",
    create: "Crear mi wallet",
    one: "Tenés una wallet propia.",
    many: (n: number) => `Tenés ${n} wallets propias.`,
    open: "Abrir",
    createAnother: "Crear otra",
  },
  en: {
    needLaceA: "To open the wallet",
    needLaceB: ", connect the Lace that created it. Meanwhile you are looking at the demo.",
    loading: "Looking for your wallets…",
    failed: "We could not look up your wallets right now. You are still looking at the demo.",
    retry: "Retry",
    notFoundA: "We did not find the wallet",
    notFoundB: "among this Lace's wallets. If you just created it, wait a minute and reload the page.",
    none: "This Lace does not have a wallet of its own yet.",
    create: "Create my wallet",
    one: "You have one wallet of your own.",
    many: (n: number) => `You have ${n} wallets of your own.`,
    open: "Open",
    createAnother: "Create another",
  },
} as const;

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
  onRetry,
}: {
  laceConnected: boolean;
  own: OwnWalletsState;
  /** The wallet on screen when it is one of the owner's; null on the demo. */
  viewing: DeploymentRecord | null;
  /** The wallet a /w/<address> URL asks for. */
  requested: string | null;
  onOpen: (record: DeploymentRecord) => void;
  /** Asks the registry again after it failed. */
  onRetry?: () => void;
}) {
  const t = T[useLang().lang];
  // On the owner's own wallet the chat column says it all (OwnAgentEmpty).
  if (viewing) return null;

  if (requested && !laceConnected) {
    return (
      <div className="notice notice-warn own-wallets">
        {t.needLaceA} <span className="mono">{shortAddress(requested)}</span>
        {t.needLaceB}
      </div>
    );
  }

  if (!laceConnected) return null;
  if (own.status === "loading") return <div className="notice own-wallets">{t.loading}</div>;
  if (own.status === "error") {
    return (
      <div className="notice own-wallets">
        {t.failed}{" "}
        {onRetry && (
          <button className="btn btn-link" onClick={onRetry}>
            {t.retry}
          </button>
        )}
      </div>
    );
  }
  if (own.status !== "ready") return null;

  if (requested && !own.wallets.some((w) => addressOf(w) === requested)) {
    return (
      <div className="notice notice-warn own-wallets">
        {t.notFoundA} <span className="mono">{shortAddress(requested)}</span> {t.notFoundB}
      </div>
    );
  }

  if (own.wallets.length === 0) {
    return (
      <div className="notice own-wallets">
        {t.none} <a href="/crear">{t.create}</a>
      </div>
    );
  }

  return (
    <div className="notice own-wallets">
      {own.wallets.length === 1 ? t.one : t.many(own.wallets.length)}{" "}
      {own.wallets.map((w) => (
        <button key={addressOf(w)} className="btn btn-link" onClick={() => onOpen(w)}>
          {t.open} <span className="mono">{shortAddress(addressOf(w))}</span>
        </button>
      ))}{" "}
      <a href="/crear">{t.createAnother}</a>
    </div>
  );
}
