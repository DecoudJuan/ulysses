import { useCallback, useState, type ReactNode } from "react";
import type { WalletState } from "ulysses-off-chain";
import type { LaceConnectionState } from "../../wallet/useLaceWallet";
import type { Backdrop, Prefs, Theme } from "../../lib/prefs";
import { formatAda, shortAddress } from "../../lib/format";
import { FreezeToggle } from "../FreezeToggle";
import { CopyButton } from "./CopyButton";
import { HeaderMenu, Icons } from "./HeaderMenu";
import { useChainTip } from "./useChainTip";

type MenuId = "apariencia" | "demo" | "ajustes";
// Dev only (?shot=…menu-ajustes): a menu open for the captures.
const DEV_MENU = import.meta.env.DEV
  ? ((new URLSearchParams(location.search).get("shot") ?? "").match(/menu-(apariencia|demo|ajustes)/)?.[1] as MenuId | undefined)
  : undefined;

const THEMES: { value: Theme; label: string }[] = [
  { value: "claro", label: "Claro" },
  { value: "oscuro", label: "Oscuro" },
];
const BACKDROPS: { value: Backdrop; label: string }[] = [
  { value: "oceano", label: "Bajo el agua" },
  { value: "barco", label: "El barco" },
  { value: "sirenas", label: "Las sirenas" },
  { value: "mastil", label: "El mástil" },
  { value: "horizonte", label: "Horizonte" },
];

const ada = (lovelace: bigint) => Number(lovelace) / 1_000_000;
const fmt = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });
const clock = (ms: number) => new Date(ms).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "esta hora", "hoy" or "este período", from the wallet's interval. */
function perWord(intervalMs: number): string {
  if (intervalMs === 3_600_000) return "esta hora";
  if (intervalMs === 86_400_000) return "hoy";
  return "este período";
}

export interface BandProps {
  // Nav
  lace: LaceConnectionState;
  onConnect: () => void;
  onDisconnect: () => void;
  walletAddress: string | null;
  agentAddress: string | null;
  freeze: { frozen: boolean; canToggle: boolean; onToggle: () => void; pending: "freeze" | "unfreeze" | null } | null;
  prefs: Prefs;
  onPref: <K extends keyof Prefs>(k: K, v: Prefs[K]) => void;
  demoMenu: (close: () => void) => ReactNode;
  isOwner: boolean;
  onOpenSettings: () => void;
  onOpenOnboarding: () => void;
  /** An own wallet's agent key kept in this browser: export it or forget it. */
  ownAgentKey?: { onForget: () => void; onExport: () => void } | null;
  // Hero
  stateText: string;
  wallet: WalletState | null;
  intervalMs: number | null;
  agentLovelace: bigint | null;
  /** The settings page shows its own title instead of the budget. */
  title?: { kicker: string; heading: string };
}

/** Top band over the backdrop photo: the floating nav and, under it, what the agent can spend. */
export function TopBand(p: BandProps) {
  return (
    <section className="pn-band">
      <Nav {...p} />
      {p.title ? <PageTitle {...p.title} /> : <Budget {...p} />}
    </section>
  );
}

function Nav(p: BandProps) {
  const [menu, setMenu] = useState<MenuId | null>(DEV_MENU ?? null);
  const tip = useChainTip();
  const onApariencia = useCallback((o: boolean) => setMenu(o ? "apariencia" : null), []);
  const onDemo = useCallback((o: boolean) => setMenu(o ? "demo" : null), []);
  const onAjustes = useCallback((o: boolean) => setMenu(o ? "ajustes" : null), []);
  const close = useCallback(() => setMenu(null), []);

  return (
    <nav className="pn-nav" aria-label="Barra principal">
      <a className="pn-brand" href="https://ulysses-wallet.pages.dev/" title="Inicio de Ulysses">
        <img src="/brand/ulysses-64.png" alt="" width={30} height={30} />
        <span>ulysses</span>
      </a>

      <div className="pn-nav-mid">
        <span className="pn-net">
          <span className="pn-live" aria-hidden="true" />
          Preprod
          {tip !== null && (
            <>
              {" · bloque "}
              <span className="num">{tip.toLocaleString("es-AR")}</span>
            </>
          )}
        </span>
        {p.walletAddress && (
          <>
            <span className="pn-nav-sep" aria-hidden="true" />
            <span className="pn-nav-addr">
              <span className="mono" title={p.walletAddress}>
                {shortAddress(p.walletAddress)}
              </span>
              <CopyButton value={p.walletAddress} label="Copiar la dirección de la wallet" className="on-dark" />
            </span>
          </>
        )}
      </div>

      <div className="pn-nav-right">
        {p.freeze && <FreezeToggle {...p.freeze} />}
        <LaceButton state={p.lace} onConnect={p.onConnect} />
        <HeaderMenu label="Apariencia" title="Apariencia: tema y fondo" icon={Icons.appearance} open={menu === "apariencia"} onOpenChange={onApariencia}>
          <span className="pn-menu-label" id="pn-theme-label">
            Tema
          </span>
          <div className="pn-seg" role="group" aria-labelledby="pn-theme-label">
            {THEMES.map((t) => (
              <button key={t.value} type="button" aria-pressed={p.prefs.theme === t.value} onClick={() => p.onPref("theme", t.value)}>
                {t.label}
              </button>
            ))}
          </div>
          <span className="pn-menu-label" id="pn-bg-label">
            Fondo
          </span>
          <div className="pn-thumbs" role="group" aria-labelledby="pn-bg-label">
            {BACKDROPS.map((b) => (
              <button
                key={b.value}
                type="button"
                className={`pn-thumb thumb-${b.value}`}
                aria-pressed={p.prefs.backdrop === b.value}
                aria-label={b.label}
                title={b.label}
                onClick={() => p.onPref("backdrop", b.value)}
              />
            ))}
          </div>
        </HeaderMenu>
        <HeaderMenu label="Modo demo" title="Modo demo: escenarios y ataques" icon={Icons.demo} open={menu === "demo"} onOpenChange={onDemo} wide>
          {p.demoMenu(close)}
        </HeaderMenu>
        <HeaderMenu
          label="Ajustes"
          title="Ajustes: cuenta, preferencias y contrato"
          icon={Icons.settings}
          open={menu === "ajustes"}
          onOpenChange={onAjustes}
          buttonProps={{ "data-open-settings": "", "data-open-onboarding": "" }}
        >
          <SettingsMenu {...p} close={close} />
        </HeaderMenu>
      </div>
    </nav>
  );
}

function SettingsMenu(p: BandProps & { close: () => void }) {
  const lace = p.lace;
  return (
    <>
      <span className="pn-menu-label">Cuenta</span>
      <div className="pn-menu-row">
        <span className="pn-menu-row-main">
          {lace.status === "connected" ? "Lace conectada" : "Lace sin conectar"}
          {lace.status === "connected" && <span className="mono pn-menu-sub">{shortAddress(lace.address)}</span>}
        </span>
        {lace.status === "connected" ? (
          <button type="button" className="pn-link" onClick={p.onDisconnect}>
            Desconectar
          </button>
        ) : lace.status === "unavailable" ? (
          <a className="pn-link" href="https://www.lace.io" target="_blank" rel="noreferrer">
            Instalar Lace
          </a>
        ) : (
          <button type="button" className="pn-link" onClick={p.onConnect} disabled={lace.status === "connecting"}>
            Conectar
          </button>
        )}
      </div>
      <div className="pn-menu-row">
        <span className="pn-menu-row-main">
          Llave del agente
          <span className="mono pn-menu-sub">{p.agentAddress ? shortAddress(p.agentAddress) : "no está en este navegador"}</span>
        </span>
        {p.agentAddress && <CopyButton value={p.agentAddress} label="Copiar la dirección de la llave del agente" />}
      </div>
      {p.ownAgentKey && (
        <>
          <button type="button" className="pn-menu-item" onClick={p.ownAgentKey.onExport} aria-describedby="pn-export-why">
            Exportar la llave del agente
            <span className="pn-menu-value">agent.key</span>
          </button>
          <p id="pn-export-why" className="pn-menu-note">
            Con ese archivo se paga desde la wallet, dentro de las reglas: guardalo solo en tu computadora.
          </p>
          <button
            type="button"
            className="pn-menu-item"
            onClick={() => {
              const sure = window.confirm(
                "Se borra la llave del agente de este navegador. Si no tenés otra copia (agent.key en tu computadora o una exportada), no se puede recuperar. ¿Olvidarla?",
              );
              if (!sure) return;
              p.close();
              p.ownAgentKey?.onForget();
            }}
          >
            Olvidar la llave en este navegador
          </button>
        </>
      )}

      <span className="pn-menu-label">Preferencias</span>
      <div className="pn-menu-row">
        <span id="pn-lang-label">Idioma del agente</span>
        <div className="pn-seg pn-seg-sm" role="group" aria-labelledby="pn-lang-label">
          {(["es", "en"] as const).map((l) => (
            <button key={l} type="button" aria-pressed={p.prefs.agentLang === l} onClick={() => p.onPref("agentLang", l)}>
              {l === "es" ? "Español" : "English"}
            </button>
          ))}
        </div>
      </div>
      <div className="pn-menu-row">
        <span>Red</span>
        <span className="pn-menu-value">Preprod</span>
      </div>

      <span className="pn-menu-label">Contrato</span>
      <button
        type="button"
        className="pn-menu-item"
        disabled={!p.isOwner}
        aria-describedby={p.isOwner ? undefined : "pn-settings-why"}
        onClick={() => {
          p.close();
          p.onOpenSettings();
        }}
      >
        Cambiar el contrato
        <span className="pn-menu-value">abre la página</span>
      </button>
      {!p.isOwner && (
        <p id="pn-settings-why" className="pn-menu-note">
          Solo el dueño: conectá Lace con una llave de dueño.
        </p>
      )}
      <button
        type="button"
        className="pn-menu-item"
        onClick={() => {
          p.close();
          p.onOpenOnboarding();
        }}
      >
        Cómo funciona
        <span className="pn-menu-value">recorrido de 5 pasos</span>
      </button>
    </>
  );
}

function LaceButton({ state, onConnect }: { state: LaceConnectionState; onConnect: () => void }) {
  switch (state.status) {
    case "idle":
      return (
        <button type="button" className="pn-pill pn-pill-solid" onClick={onConnect}>
          Conectar Lace
        </button>
      );
    case "unavailable":
      return (
        <a className="pn-pill" href="https://www.lace.io" target="_blank" rel="noreferrer" title="Para firmar como dueño hace falta Lace">
          Instalar Lace
        </a>
      );
    case "connecting":
      return (
        <span className="pn-pill" role="status">
          Conectando…
        </span>
      );
    case "wrong-network":
      return (
        <span className="pn-pill is-bad" title="Abrí Lace y cambiá la red a preprod; después volvé a conectar.">
          Lace en otra red
        </span>
      );
    case "error":
      return (
        <button type="button" className="pn-pill is-bad" onClick={onConnect} title={state.message}>
          Reintentar Lace
        </button>
      );
    case "connected":
      return (
        <span className="pn-pill" title={`Dueño conectado con Lace: ${state.address}`}>
          <span className="pn-pill-label">Dueño</span>
          <span className="mono">{shortAddress(state.address)}</span>
        </span>
      );
  }
}

function Budget(p: BandProps) {
  const cap = p.wallet?.cap ?? null;
  const per = p.intervalMs ? perWord(p.intervalMs) : "este período";
  const left = cap ? Math.max(0, ada(cap.lovelace) - ada(cap.spentThisPeriod)) : null;
  const ratio = cap && cap.lovelace > 0n ? Math.min(1, ada(cap.spentThisPeriod) / ada(cap.lovelace)) : 0;
  const frozen = !!p.wallet?.frozen;

  return (
    <div className="pn-hero">
      <div className="pn-hero-main">
        <span className="pn-hero-state" role="status">
          {p.stateText}
          {cap && ` · se renueva a las ${clock(cap.periodEnd)}`}
        </span>
        {p.wallet === null ? (
          <span className="pn-hero-big pn-hero-skel" aria-busy="true">
            Leyendo la wallet…
          </span>
        ) : frozen ? (
          <h1 className="pn-hero-big">Congelada: no puede gastar</h1>
        ) : cap && left !== null ? (
          <h1 className="pn-hero-big">
            Puede gastar <span className="pn-tnum">{fmt(left)}</span> tADA {per}
          </h1>
        ) : (
          <h1 className="pn-hero-big">Sin tope por período</h1>
        )}
        {cap && (
          <div
            className={`pn-meter${ratio >= 0.95 ? " is-bad" : ratio >= 0.7 ? " is-warn" : ""}`}
            role="progressbar"
            aria-label={`Gastado ${per}`}
            aria-valuemin={0}
            aria-valuemax={ada(cap.lovelace)}
            aria-valuenow={ada(cap.spentThisPeriod)}
            aria-valuetext={`${fmt(ada(cap.spentThisPeriod))} de ${fmt(ada(cap.lovelace))} tADA`}
          >
            <span style={{ transform: `scaleX(${ratio})` }} />
          </div>
        )}
      </div>
      <dl className="pn-hero-facts">
        <div>
          <dt>Saldo de la wallet</dt>
          <dd className="num">{p.wallet ? formatAda(p.wallet.lovelace) : "…"}</dd>
        </div>
        {p.agentLovelace !== null && (
          <div title="La llave del agente paga las comisiones de red de cada pago">
            <dt>Para comisiones</dt>
            <dd className="num">{formatAda(p.agentLovelace)}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function PageTitle({ kicker, heading }: { kicker: string; heading: string }) {
  return (
    <div className="pn-hero">
      <div className="pn-hero-main">
        <span className="pn-hero-state">{kicker}</span>
        <span className="pn-hero-big">
          {heading}
        </span>
      </div>
    </div>
  );
}
