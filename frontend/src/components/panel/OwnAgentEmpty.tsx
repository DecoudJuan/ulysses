import { useId, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { CopyButton } from "./CopyButton";
import { useScrollFade } from "../../lib/useScrollFade";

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
const WIN_SHOWN = "C:\\Users\\<tu usuario>\\.ulysses\\agent.key";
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
  const [tab, setTab] = useState<Tab>(() =>
    import.meta.env.DEV && new URLSearchParams(location.search).get("shot")?.includes("desktop") ? "desktop" : "here",
  );
  const id = useId();
  const fade = useScrollFade<HTMLElement>();
  const tabs: { key: Tab; label: string }[] = [
    { key: "here", label: "En esta página" },
    { key: "desktop", label: "En Claude Desktop" },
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
          Hablá con tu agente
        </h2>
        <p className="pn-own-lede">Elegí dónde. Las reglas de la wallet valen igual en los dos lugares.</p>

        <div className="pn-seg pn-own-tabs" role="tablist" aria-label="Dónde usar el agente" onKeyDown={onTabKey}>
          {tabs.map((t) => (
            <button
              key={t.key}
              id={`${id}-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              aria-pressed={tab === t.key}
              aria-controls={`${id}-panel`}
              tabIndex={tab === t.key ? 0 : -1}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${tab}`} className="pn-own-panel" key={tab}>
          {tab === "here" ? <HerePanel onLoadKey={onLoadKey} checking={checking} /> : <DesktopPanel />}
        </div>

        <button type="button" className="pn-own-demo" onClick={onDemo}>
          Ver la demo
        </button>
      </div>
    </section>
  );
}

function HerePanel({ onLoadKey, checking }: { onLoadKey: (file: File) => Promise<string | null>; checking: boolean }) {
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
        Cargá la llave de tu agente: el archivo <span className="pn-own-file">agent.key</span> que creó el comando. Después
        le pedís los pagos en este chat.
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
          {working ? "Comprobando la llave…" : "Elegir agent.key"}
        </button>
        <span className="pn-own-drop-hint">o arrastralo acá</span>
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
          <span>Dónde está</span>
        </div>
        <dl className="pn-own-paths">
          <div className="pn-own-path">
            <dt>Windows</dt>
            <dd>
              <code>{WIN_SHOWN}</code>
              <CopyButton value={WIN_COPY} label="Copiar la ruta de Windows" />
            </dd>
          </div>
          <div className="pn-own-path">
            <dt>Mac y Linux</dt>
            <dd>
              <code>{UNIX_PATH}</code>
              <CopyButton value={UNIX_PATH} label="Copiar la ruta de Mac y Linux" />
            </dd>
          </div>
        </dl>
        <p className="pn-own-block-note">
          La carpeta .ulysses está oculta. Copiá la ruta y pegala en el selector de archivos: en Windows, en el campo del
          nombre; en Mac, después de apretar Cmd + Shift + G.
        </p>
      </div>

      <p className="pn-own-note">
        La llave queda solo en este navegador: no se manda a ningún lado. Es una llave de testnet, mueve tADA de prueba.
        Si creaste la wallet desde esta web en otro navegador, la llave está allá.
      </p>
    </>
  );
}

function DesktopPanel() {
  return (
    <>
      <ol className="pn-own-steps">
        <li>
          <strong>Instalá Claude Desktop.</strong>{" "}
          <a href="https://claude.ai/download" target="_blank" rel="noreferrer">
            claude.ai/download
          </a>
        </li>
        <li>
          <strong>Abrí la configuración.</strong> En Claude Desktop: Settings &gt; Developer &gt; Edit Config. Se abre este
          archivo:
          <span className="pn-own-os">
            Windows <code>%APPDATA%\Claude\claude_desktop_config.json</code>
          </span>
          <span className="pn-own-os">
            Mac <code>~/Library/Application Support/Claude/claude_desktop_config.json</code>
          </span>
        </li>
        <li>
          <strong>Pegá esto y guardá.</strong> Si el archivo ya tiene otros servidores, sumá solo el bloque de ulysses.
          <div className="pn-own-block">
            <div className="pn-own-label">
              <span>claude_desktop_config.json</span>
              <CopyButton value={CONFIG} label="Copiar la configuración" />
            </div>
            <pre className="pn-own-code">
              <code>{CONFIG}</code>
            </pre>
          </div>
        </li>
        <li>
          <strong>Cerrá Claude Desktop y abrilo de nuevo.</strong>
        </li>
        <li>
          <strong>Probalo.</strong> Preguntale: “¿Cuánto puedo gastar hoy?”
        </li>
      </ol>

      <p className="pn-own-note">
        Tiene que ser la computadora donde corriste el comando: la llave está ahí. Si creaste la wallet desde esta web,
        exportá la llave en Ajustes &gt; Cuenta y guardala como .ulysses/agent.key en tu carpeta de usuario.
      </p>

      <div className="pn-own-block">
        <div className="pn-own-label">
          <span>Con Claude Code, una línea</span>
          <CopyButton value={CLAUDE_CODE} label="Copiar el comando de Claude Code" />
        </div>
        <pre className="pn-own-code">
          <code>{CLAUDE_CODE}</code>
        </pre>
      </div>
    </>
  );
}
