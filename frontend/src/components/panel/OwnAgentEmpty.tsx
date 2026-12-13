import { useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { CopyButton } from "./CopyButton";
import { useScrollFade } from "../../lib/useScrollFade";
import { useLang } from "../../lib/lang";

const T = {
  es: {
    tabHere: "En esta página",
    tabDesktop: "En Claude Desktop",
    title: "Hablá con tu agente",
    lede: "Elegí dónde. Las reglas de la wallet valen igual en los dos lugares.",
    tabsLabel: "Dónde usar el agente",
    demo: "Ver la demo",
    winUser: "<tu usuario>",
    hereIntroA: "Cargá la llave de tu agente: el archivo",
    hereIntroB: "que creó el comando. Después le pedís los pagos en este chat.",
    checking: "Comprobando la llave…",
    pick: "Elegir agent.key",
    drag: "o arrastralo acá",
    where: "Dónde está",
    macLinux: "Mac y Linux",
    copyWin: "Copiar la ruta de Windows",
    copyUnix: "Copiar la ruta de Mac y Linux",
    hidden:
      "La carpeta .ulysses está oculta. Copiá la ruta y pegala en el selector de archivos: en Windows, en el campo del nombre; en Mac, después de apretar Cmd + Shift + G.",
    keyNote:
      "La llave queda solo en este navegador: no se manda a ningún lado. Es una llave de testnet, mueve tADA de prueba. Si creaste la wallet desde esta web en otro navegador, la llave está allá.",
    s1: "Instalá Claude Desktop.",
    s2: "Abrí la configuración.",
    s2b: "En Claude Desktop: Settings > Developer > Edit Config. Se abre este archivo:",
    s3: "Pegá esto y guardá.",
    s3b: "Si el archivo ya tiene otros servidores, sumá solo el bloque de ulysses.",
    copyConfig: "Copiar la configuración",
    s4: "Cerrá Claude Desktop y abrilo de nuevo.",
    s5: "Probalo.",
    s5b: "Preguntale: “¿Cuánto puedo gastar hoy?”",
    deskNote:
      "Tiene que ser la computadora donde corriste el comando: la llave está ahí. Si creaste la wallet desde esta web, exportá la llave en Ajustes > Cuenta y guardala como .ulysses/agent.key en tu carpeta de usuario.",
    oneLine: "Con Claude Code, una línea",
    copyCode: "Copiar el comando de Claude Code",
  },
  en: {
    tabHere: "On this page",
    tabDesktop: "In Claude Desktop",
    title: "Talk to your agent",
    lede: "Pick where. The wallet's rules apply the same in both places.",
    tabsLabel: "Where to use the agent",
    demo: "See the demo",
    winUser: "<your user>",
    hereIntroA: "Load your agent's key: the",
    hereIntroB: "file the command created. Then you ask it for payments in this chat.",
    checking: "Checking the key…",
    pick: "Choose agent.key",
    drag: "or drag it here",
    where: "Where it is",
    macLinux: "Mac and Linux",
    copyWin: "Copy the Windows path",
    copyUnix: "Copy the Mac and Linux path",
    hidden:
      "The .ulysses folder is hidden. Copy the path and paste it into the file picker: on Windows, in the name field; on Mac, after pressing Cmd + Shift + G.",
    keyNote:
      "The key stays only in this browser: it is not sent anywhere. It is a testnet key and moves test tADA. If you created the wallet from this site in another browser, the key is there.",
    s1: "Install Claude Desktop.",
    s2: "Open the settings.",
    s2b: "In Claude Desktop: Settings > Developer > Edit Config. This file opens:",
    s3: "Paste this and save.",
    s3b: "If the file already has other servers, add only the ulysses block.",
    copyConfig: "Copy the configuration",
    s4: "Close Claude Desktop and open it again.",
    s5: "Try it.",
    s5b: "Ask it: “How much can I spend today?”",
    deskNote:
      "It has to be the computer where you ran the command: the key is there. If you created the wallet from this site, export the key in Settings > Account and save it as .ulysses/agent.key in your user folder.",
    oneLine: "With Claude Code, one line",
    copyCode: "Copy the Claude Code command",
  },
} as const;

/** The MCP server version Claude Desktop and Claude Code run. */
const SERVER = "ulysses-wallet@0.5.2";
const CONFIG = `{
  "mcpServers": {
    "ulysses": { "command": "npx", "args": ["-y", "${SERVER}"] }
  }
}`;
const CLAUDE_CODE = `claude mcp add ulysses -- npx -y ${SERVER}`;

// Where `ulysses-wallet create` leaves the key. On Windows the copied form
// pastes as is into the file picker's name box.
const winShown = (user: string) => `C:\\Users\\${user}\\.ulysses\\agent.key`;
const WIN_COPY = "%USERPROFILE%\\.ulysses\\agent.key";
const UNIX_PATH = "~/.ulysses/agent.key";

type Tab = "here" | "desktop";

/**
 * The chat column of an own wallet when this browser has no key for its agent:
 * two ways to talk to it. Here, by loading agent.key (checked against the
 * chain, kept only in this browser), or from Claude Desktop on the computer
 * where `create` ran.
 */
export function OwnAgentEmpty({
  onDemo,
  onLoadKey,
  checking,
}: {
  onDemo: () => void;
  onLoadKey: (file: File) => Promise<string | null>;
  checking: boolean;
}) {
  // Dev only: ?shot=…desktop opens the second tab, for the captures.
  const t = T[useLang().lang];
  const [tab, setTab] = useState<Tab>(() =>
    import.meta.env.DEV && new URLSearchParams(location.search).get("shot")?.includes("desktop") ? "desktop" : "here",
  );
  const id = useId();
  const fade = useScrollFade<HTMLElement>();
  const tabs: { key: Tab; label: string }[] = [
    { key: "here", label: t.tabHere },
    { key: "desktop", label: t.tabDesktop },
  ];
  const onTabKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next: Tab = tab === "here" ? "desktop" : "here";
    setTab(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  };

  return (
    <section ref={fade} className="pn-own" aria-labelledby="pn-own-title">
      <div className="pn-own-body">
        <h2 id="pn-own-title" className="pn-own-title">
          {t.title}
        </h2>
        <p className="pn-own-lede">{t.lede}</p>

        <div className="pn-seg pn-own-tabs" role="tablist" aria-label={t.tabsLabel} onKeyDown={onTabKey}>
          {tabs.map((tb) => (
            <button
              key={tb.key}
              id={`${id}-tab-${tb.key}`}
              type="button"
              role="tab"
              aria-selected={tab === tb.key}
              aria-pressed={tab === tb.key}
              aria-controls={`${id}-panel`}
              tabIndex={tab === tb.key ? 0 : -1}
              onClick={() => setTab(tb.key)}
            >
              {tb.label}
            </button>
          ))}
        </div>

        <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${tab}`} className="pn-own-panel" key={tab}>
          {tab === "here" ? <HerePanel onLoadKey={onLoadKey} checking={checking} /> : <DesktopPanel />}
        </div>

        <button type="button" className="pn-own-demo" onClick={onDemo}>
          {t.demo}
        </button>
      </div>
    </section>
  );
}

function HerePanel({ onLoadKey, checking }: { onLoadKey: (file: File) => Promise<string | null>; checking: boolean }) {
  const t = T[useLang().lang];
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const working = busy || checking;

  async function take(file: File | undefined) {
    if (!file || working) return;
    setError(null);
    setBusy(true);
    try {
      setError(await onLoadKey(file));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void take(e.dataTransfer.files[0]);
  };

  return (
    <>
      <p className="pn-own-step-text">
        {t.hereIntroA} <span className="pn-own-file">agent.key</span> {t.hereIntroB}
      </p>

      <div
        className={`pn-own-drop${over ? " is-over" : ""}${error ? " is-error" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <button type="button" className="pn-btn pn-btn-solid" onClick={() => input.current?.click()} disabled={working}>
          {working ? t.checking : t.pick}
        </button>
        <span className="pn-own-drop-hint">{t.drag}</span>
        <input
          ref={input}
          type="file"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => void take(e.target.files?.[0])}
        />
      </div>
      {error && (
        <p className="pn-own-error" role="alert">
          {error}
        </p>
      )}

      <div className="pn-own-block">
        <div className="pn-own-label">
          <span>{t.where}</span>
        </div>
        <dl className="pn-own-paths">
          <div className="pn-own-path">
            <dt>Windows</dt>
            <dd>
              <code>{winShown(t.winUser)}</code>
              <CopyButton value={WIN_COPY} label={t.copyWin} />
            </dd>
          </div>
          <div className="pn-own-path">
            <dt>{t.macLinux}</dt>
            <dd>
              <code>{UNIX_PATH}</code>
              <CopyButton value={UNIX_PATH} label={t.copyUnix} />
            </dd>
          </div>
        </dl>
        <p className="pn-own-block-note">
          {t.hidden}
        </p>
      </div>

      <p className="pn-own-note">
        {t.keyNote}
      </p>
    </>
  );
}

function DesktopPanel() {
  const t = T[useLang().lang];
  return (
    <>
      <ol className="pn-own-steps">
        <li>
          <strong>{t.s1}</strong>{" "}
          <a href="https://claude.ai/download" target="_blank" rel="noreferrer">
            claude.ai/download
          </a>
        </li>
        <li>
          <strong>{t.s2}</strong> {t.s2b}
          <span className="pn-own-os">
            Windows <code>%APPDATA%\Claude\claude_desktop_config.json</code>
          </span>
          <span className="pn-own-os">
            Mac <code>~/Library/Application Support/Claude/claude_desktop_config.json</code>
          </span>
        </li>
        <li>
          <strong>{t.s3}</strong> {t.s3b}
          <div className="pn-own-block">
            <div className="pn-own-label">
              <span>claude_desktop_config.json</span>
              <CopyButton value={CONFIG} label={t.copyConfig} />
            </div>
            <pre className="pn-own-code">
              <code>{CONFIG}</code>
            </pre>
          </div>
        </li>
        <li>
          <strong>{t.s4}</strong>
        </li>
        <li>
          <strong>{t.s5}</strong> {t.s5b}
        </li>
      </ol>

      <p className="pn-own-note">
        {t.deskNote}
      </p>

      <div className="pn-own-block">
        <div className="pn-own-label">
          <span>{t.oneLine}</span>
          <CopyButton value={CLAUDE_CODE} label={t.copyCode} />
        </div>
        <pre className="pn-own-code">
          <code>{CLAUDE_CODE}</code>
        </pre>
      </div>
    </>
  );
}
