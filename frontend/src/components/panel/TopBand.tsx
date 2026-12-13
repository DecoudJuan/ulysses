import { useCallback, useState, type ReactNode } from "react";
import type { WalletState } from "ulysses-off-chain";
import type { LaceConnectionState } from "../../wallet/useLaceWallet";
import type { Backdrop, Prefs, Theme } from "../../lib/prefs";
import { formatAda, shortAddress } from "../../lib/format";
import { FreezeToggle } from "../FreezeToggle";
import { CopyButton } from "./CopyButton";
import { HeaderMenu, Icons } from "./HeaderMenu";
import { useChainTip } from "./useChainTip";
import { useLang, type Lang } from "../../lib/lang";

type MenuId = "apariencia" | "demo" | "ajustes";
// Dev only (?shot=…menu-ajustes): a menu open for the captures.
const DEV_MENU = import.meta.env.DEV
  ? ((new URLSearchParams(location.search).get("shot") ?? "").match(/menu-(apariencia|demo|ajustes)/)?.[1] as MenuId | undefined)
  : undefined;

const T = {
  es: {
    themes: { claro: "Claro", oscuro: "Oscuro" },
    backdrops: { oceano: "Bajo el agua", barco: "El barco", sirenas: "Las sirenas", mastil: "El mástil", horizonte: "Horizonte" },
    perHour: "esta hora",
    perDay: "hoy",
    perPeriod: "este período",
    mainNav: "Barra principal",
    home: "Inicio de Ulysses",
    block: " · bloque ",
    copyWallet: "Copiar la dirección de la wallet",
    appearance: "Apariencia",
    appearanceTitle: "Apariencia: tema y fondo",
    theme: "Tema",
    backdrop: "Fondo",
    demo: "Modo demo",
    demoTitle: "Modo demo: escenarios y ataques",
    settings: "Ajustes",
    settingsTitle: "Ajustes: cuenta, preferencias y contrato",
    account: "Cuenta",
    laceOn: "Lace conectada",
    laceOff: "Lace sin conectar",
    disconnect: "Desconectar",
    installLace: "Instalar Lace",
    connect: "Conectar",
    agentKey: "Llave del agente",
    notInBrowser: "no está en este navegador",
    copyAgent: "Copiar la dirección de la llave del agente",
    exportKey: "Exportar la llave del agente",
    exportWhy: "Con ese archivo se paga desde la wallet, dentro de las reglas: guardalo solo en tu computadora.",
    forgetConfirm:
      "Se borra la llave del agente de este navegador. Si no tenés otra copia (agent.key en tu computadora o una exportada), no se puede recuperar. ¿Olvidarla?",
    forgetKey: "Olvidar la llave en este navegador",
    prefs: "Preferencias",
    agentLang: "Idioma del agente",
    agentFollows: "El agente habla en el idioma del sitio. Elegí uno acá si querés fijarlo.",
    langPinned: "Idioma fijado a mano.",
    backToSite: "Volver al idioma del sitio",
    network: "Red",
    contract: "Contrato",
    changeContract: "Cambiar el contrato",
    opensPage: "abre la página",
    ownerOnly: "Solo el dueño: conectá Lace con una llave de dueño.",
    how: "Cómo funciona",
    tour: "recorrido de 5 pasos",
    connectLace: "Conectar Lace",
    laceNeeded: "Para firmar como dueño hace falta Lace",
    connecting: "Conectando…",
    wrongNet: "Abrí Lace y cambiá la red a preprod; después volvé a conectar.",
    wrongNetLabel: "Lace en otra red",
    retry: "Reintentar Lace",
    ownerConnected: "Dueño conectado con Lace:",
    owner: "Dueño",
    renews: "se renueva a las",
    reading: "Leyendo la wallet…",
    frozen: "Congelada: no puede gastar",
    canSpend: "Puede gastar",
    noCap: "Sin tope por período",
    spent: "Gastado",
    of: "de",
    balance: "Saldo de la wallet",
    forFees: "Para comisiones",
    feesTitle: "La llave del agente paga las comisiones de red de cada pago",
  },
  en: {
    themes: { claro: "Light", oscuro: "Dark" },
    backdrops: { oceano: "Underwater", barco: "The ship", sirenas: "The sirens", mastil: "The mast", horizonte: "Horizon" },
    perHour: "this hour",
    perDay: "today",
    perPeriod: "this period",
    mainNav: "Main bar",
    home: "Ulysses home",
    block: " · block ",
    copyWallet: "Copy the wallet address",
    appearance: "Appearance",
    appearanceTitle: "Appearance: theme and backdrop",
    theme: "Theme",
    backdrop: "Backdrop",
    demo: "Demo mode",
    demoTitle: "Demo mode: scenarios and attacks",
    settings: "Settings",
    settingsTitle: "Settings: account, preferences and contract",
    account: "Account",
    laceOn: "Lace connected",
    laceOff: "Lace not connected",
    disconnect: "Disconnect",
    installLace: "Install Lace",
    connect: "Connect",
    agentKey: "Agent key",
    notInBrowser: "not in this browser",
    copyAgent: "Copy the agent key address",
    exportKey: "Export the agent key",
    exportWhy: "That file can pay from the wallet, within the rules: keep it only on your computer.",
    forgetConfirm:
      "This deletes the agent key from this browser. Unless you have another copy (agent.key on your computer or an exported one), it cannot be recovered. Forget it?",
    forgetKey: "Forget the key in this browser",
    prefs: "Preferences",
    agentLang: "Agent language",
    agentFollows: "The agent speaks the site language. Pick one here to pin it.",
    langPinned: "Language pinned by hand.",
    backToSite: "Back to the site language",
    network: "Network",
    contract: "Contract",
    changeContract: "Change the contract",
    opensPage: "opens the page",
    ownerOnly: "Owner only: connect Lace with an owner key.",
    how: "How it works",
    tour: "5-step tour",
    connectLace: "Connect Lace",
    laceNeeded: "Signing as the owner needs Lace",
    connecting: "Connecting…",
    wrongNet: "Open Lace and switch the network to preprod; then connect again.",
    wrongNetLabel: "Lace on another network",
    retry: "Retry Lace",
    ownerConnected: "Owner connected with Lace:",
    owner: "Owner",
    renews: "renews at",
    reading: "Reading the wallet…",
    frozen: "Frozen: it cannot spend",
    canSpend: "Can spend",
    noCap: "No cap per period",
    spent: "Spent",
    of: "of",
    balance: "Wallet balance",
    forFees: "For fees",
    feesTitle: "The agent key pays the network fees of every payment",
  },
} as const;

const THEME_VALUES: Theme[] = ["claro", "oscuro"];
const BACKDROP_VALUES: Backdrop[] = ["oceano", "barco", "sirenas", "mastil", "horizonte"];

const ada = (lovelace: bigint) => Number(lovelace) / 1_000_000;
const locale = (lang: Lang) => (lang === "es" ? "es-AR" : "en-US");
const fmt = (n: number, lang: Lang) => n.toLocaleString(locale(lang), { maximumFractionDigits: 2 });
const clock = (ms: number, lang: Lang) =>
  new Date(ms).toLocaleTimeString(locale(lang), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "this hour", "today" or "this period", from the wallet's interval. */
function perWord(intervalMs: number, lang: Lang): string {
  const t = T[lang];
  if (intervalMs === 3_600_000) return t.perHour;
  if (intervalMs === 86_400_000) return t.perDay;
  return t.perPeriod;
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

/**
 * The site language, in the demo's own chrome. One switch: the interface and
 * the agent follow it, unless the owner picked the agent's language by hand in
 * Ajustes (see lib/prefs.ts).
 */
function LangSwitch() {
  const { lang, setLang } = useLang();
  return (
    <div className="pn-seg pn-seg-sm pn-lang" role="group" aria-label="Language / Idioma">
      {(["en", "es"] as const).map((l) => (
        <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

function Nav(p: BandProps) {
  const { lang } = useLang();
  const t = T[lang];
  const [menu, setMenu] = useState<MenuId | null>(DEV_MENU ?? null);
  const tip = useChainTip();
  const onApariencia = useCallback((o: boolean) => setMenu(o ? "apariencia" : null), []);
  const onDemo = useCallback((o: boolean) => setMenu(o ? "demo" : null), []);
  const onAjustes = useCallback((o: boolean) => setMenu(o ? "ajustes" : null), []);
  const close = useCallback(() => setMenu(null), []);

  return (
    <nav className="pn-nav" aria-label={t.mainNav}>
      <a className="pn-brand" href="https://ulysses-wallet.pages.dev/" title={t.home}>
        <img src="/brand/ulysses-64.png" alt="" width={30} height={30} />
        <span>ulysses</span>
      </a>

      <div className="pn-nav-mid">
        <span className="pn-net">
          <span className="pn-live" aria-hidden="true" />
          Preprod
          {tip !== null && (
            <>
              {t.block}
              <span className="num">{tip.toLocaleString(locale(lang))}</span>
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
              <CopyButton value={p.walletAddress} label={t.copyWallet} className="on-dark" />
            </span>
          </>
        )}
      </div>

      <div className="pn-nav-right">
        <LangSwitch />
        {p.freeze && <FreezeToggle {...p.freeze} />}
        <LaceButton state={p.lace} onConnect={p.onConnect} />
        <HeaderMenu label={t.appearance} title={t.appearanceTitle} icon={Icons.appearance} open={menu === "apariencia"} onOpenChange={onApariencia}>
          <span className="pn-menu-label" id="pn-theme-label">
            {t.theme}
          </span>
          <div className="pn-seg" role="group" aria-labelledby="pn-theme-label">
            {THEME_VALUES.map((v) => (
              <button key={v} type="button" aria-pressed={p.prefs.theme === v} onClick={() => p.onPref("theme", v)}>
                {t.themes[v]}
              </button>
            ))}
          </div>
          <span className="pn-menu-label" id="pn-bg-label">
            {t.backdrop}
          </span>
          <div className="pn-thumbs" role="group" aria-labelledby="pn-bg-label">
            {BACKDROP_VALUES.map((v) => (
              <button
                key={v}
                type="button"
                className={`pn-thumb thumb-${v}`}
                aria-pressed={p.prefs.backdrop === v}
                aria-label={t.backdrops[v]}
                title={t.backdrops[v]}
                onClick={() => p.onPref("backdrop", v)}
              />
            ))}
          </div>
        </HeaderMenu>
        <HeaderMenu label={t.demo} title={t.demoTitle} icon={Icons.demo} open={menu === "demo"} onOpenChange={onDemo} wide>
          {p.demoMenu(close)}
        </HeaderMenu>
        <HeaderMenu
          label={t.settings}
          title={t.settingsTitle}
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
  const { lang } = useLang();
  const t = T[lang];
  // The agent follows the site language until the owner picks one by hand.
  const agentLang = p.prefs.agentLangAuto ? lang : p.prefs.agentLang;
  const lace = p.lace;
  return (
    <>
      <span className="pn-menu-label">{t.account}</span>
      <div className="pn-menu-row">
        <span className="pn-menu-row-main">
          {lace.status === "connected" ? t.laceOn : t.laceOff}
          {lace.status === "connected" && <span className="mono pn-menu-sub">{shortAddress(lace.address)}</span>}
        </span>
        {lace.status === "connected" ? (
          <button type="button" className="pn-link" onClick={p.onDisconnect}>
            {t.disconnect}
          </button>
        ) : lace.status === "unavailable" ? (
          <a className="pn-link" href="https://www.lace.io" target="_blank" rel="noreferrer">
            {t.installLace}
          </a>
        ) : (
          <button type="button" className="pn-link" onClick={p.onConnect} disabled={lace.status === "connecting"}>
            {t.connect}
          </button>
        )}
      </div>
      <div className="pn-menu-row">
        <span className="pn-menu-row-main">
          {t.agentKey}
          <span className="mono pn-menu-sub">{p.agentAddress ? shortAddress(p.agentAddress) : t.notInBrowser}</span>
        </span>
        {p.agentAddress && <CopyButton value={p.agentAddress} label={t.copyAgent} />}
      </div>
      {p.ownAgentKey && (
        <>
          <button type="button" className="pn-menu-item" onClick={p.ownAgentKey.onExport} aria-describedby="pn-export-why">
            {t.exportKey}
            <span className="pn-menu-value">agent.key</span>
          </button>
          <p id="pn-export-why" className="pn-menu-note">
            {t.exportWhy}
          </p>
          <button
            type="button"
            className="pn-menu-item"
            onClick={() => {
              const sure = window.confirm(t.forgetConfirm);
              if (!sure) return;
              p.close();
              p.ownAgentKey?.onForget();
            }}
          >
            {t.forgetKey}
          </button>
        </>
      )}

      <span className="pn-menu-label">{t.prefs}</span>
      <div className="pn-menu-row">
        <span id="pn-lang-label">{t.agentLang}</span>
        <div className="pn-seg pn-seg-sm" role="group" aria-labelledby="pn-lang-label">
          {(["es", "en"] as const).map((l) => (
            <button key={l} type="button" aria-pressed={agentLang === l} onClick={() => p.onPref("agentLang", l)}>
              {l === "es" ? "Español" : "English"}
            </button>
          ))}
        </div>
      </div>
      <p className="pn-menu-note">
        {p.prefs.agentLangAuto ? (
          t.agentFollows
        ) : (
          <>
            {t.langPinned}{" "}
            <button type="button" className="pn-link" onClick={() => p.onPref("agentLangAuto", true)}>
              {t.backToSite}
            </button>
          </>
        )}
      </p>
      <div className="pn-menu-row">
        <span>{t.network}</span>
        <span className="pn-menu-value">Preprod</span>
      </div>

      <span className="pn-menu-label">{t.contract}</span>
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
        {t.changeContract}
        <span className="pn-menu-value">{t.opensPage}</span>
      </button>
      {!p.isOwner && (
        <p id="pn-settings-why" className="pn-menu-note">
          {t.ownerOnly}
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
        {t.how}
        <span className="pn-menu-value">{t.tour}</span>
      </button>
    </>
  );
}

function LaceButton({ state, onConnect }: { state: LaceConnectionState; onConnect: () => void }) {
  const { lang } = useLang();
  const t = T[lang];
  switch (state.status) {
    case "idle":
      return (
        <button type="button" className="pn-pill pn-pill-solid" onClick={onConnect}>
          {t.connectLace}
        </button>
      );
    case "unavailable":
      return (
        <a className="pn-pill" href="https://www.lace.io" target="_blank" rel="noreferrer" title={t.laceNeeded}>
          {t.installLace}
        </a>
      );
    case "connecting":
      return (
        <span className="pn-pill" role="status">
          {t.connecting}
        </span>
      );
    case "wrong-network":
      return (
        <span className="pn-pill is-bad" title={t.wrongNet}>
          {t.wrongNetLabel}
        </span>
      );
    case "error":
      return (
        <button type="button" className="pn-pill is-bad" onClick={onConnect} title={state.message}>
          {t.retry}
        </button>
      );
    case "connected":
      return (
        <span className="pn-pill" title={`${t.ownerConnected} ${state.address}`}>
          <span className="pn-pill-label">{t.owner}</span>
          <span className="mono">{shortAddress(state.address)}</span>
        </span>
      );
  }
}

function Budget(p: BandProps) {
  const { lang } = useLang();
  const t = T[lang];
  const cap = p.wallet?.cap ?? null;
  const per = p.intervalMs ? perWord(p.intervalMs, lang) : t.perPeriod;
  const left = cap ? Math.max(0, ada(cap.lovelace) - ada(cap.spentThisPeriod)) : null;
  const ratio = cap && cap.lovelace > 0n ? Math.min(1, ada(cap.spentThisPeriod) / ada(cap.lovelace)) : 0;
  const frozen = !!p.wallet?.frozen;

  return (
    <div className="pn-hero">
      <div className="pn-hero-main">
        <span className="pn-hero-state" role="status">
          {p.stateText}
          {cap && ` · ${t.renews} ${clock(cap.periodEnd, lang)}`}
        </span>
        {p.wallet === null ? (
          <span className="pn-hero-big pn-hero-skel" aria-busy="true">
            {t.reading}
          </span>
        ) : frozen ? (
          <h1 className="pn-hero-big">{t.frozen}</h1>
        ) : cap && left !== null ? (
          <h1 className="pn-hero-big">
            {t.canSpend} <span className="pn-tnum">{fmt(left, lang)}</span> tADA {per}
          </h1>
        ) : (
          <h1 className="pn-hero-big">{t.noCap}</h1>
        )}
        {cap && (
          <div
            className={`pn-meter${ratio >= 0.95 ? " is-bad" : ratio >= 0.7 ? " is-warn" : ""}`}
            role="progressbar"
            aria-label={`${t.spent} ${per}`}
            aria-valuemin={0}
            aria-valuemax={ada(cap.lovelace)}
            aria-valuenow={ada(cap.spentThisPeriod)}
            aria-valuetext={`${fmt(ada(cap.spentThisPeriod), lang)} ${t.of} ${fmt(ada(cap.lovelace), lang)} tADA`}
          >
            <span style={{ transform: `scaleX(${ratio})` }} />
          </div>
        )}
      </div>
      <dl className="pn-hero-facts">
        <div>
          <dt>{t.balance}</dt>
          <dd className="num">{p.wallet ? formatAda(p.wallet.lovelace) : "…"}</dd>
        </div>
        {p.agentLovelace !== null && (
          <div title={t.feesTitle}>
            <dt>{t.forFees}</dt>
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
