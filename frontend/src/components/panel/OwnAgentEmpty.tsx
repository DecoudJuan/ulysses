import { CopyButton } from "./CopyButton";

/** The MCP server version the empty state tells the owner to run. */
const SERVER = "ulysses-wallet@0.5.1";
const COMMAND = `npx -y ${SERVER}`;
// What `ulysses-wallet create` points the owner at (mcp/README.md):
// claude_desktop_config.json, same block for Cursor's mcp.json.
const CONFIG = `{
  "mcpServers": {
    "ulysses": { "command": "npx", "args": ["-y", "${SERVER}"] }
  }
}`;

/**
 * The chat column of the owner's own wallet: its agent runs in the owner's
 * MCP client, not in this browser, so there is no chat here. Says how to
 * start it instead.
 */
export function OwnAgentEmpty({ onDemo }: { onDemo: () => void }) {
  return (
    <section className="pn-own" aria-labelledby="pn-own-title">
      <div className="pn-own-body">
        <h2 id="pn-own-title" className="pn-own-title">
          Tu agente corre en tu computadora
        </h2>
        <p className="pn-own-lede">
          Pedile los pagos desde tu cliente MCP (Claude, Cursor u otro). Acá cambiás las reglas, aprobás pagos y congelás la
          wallet.
        </p>

        <div className="pn-own-block">
          <div className="pn-own-label">
            <span>Servidor MCP</span>
            <CopyButton value={COMMAND} label="Copiar el comando" />
          </div>
          <pre className="pn-own-code">
            <code>{COMMAND}</code>
          </pre>
        </div>

        <div className="pn-own-block">
          <div className="pn-own-label">
            <span>
              Claude Desktop, en <span className="pn-own-file">claude_desktop_config.json</span>
            </span>
            <CopyButton value={CONFIG} label="Copiar la configuración" />
          </div>
          <pre className="pn-own-code">
            <code>{CONFIG}</code>
          </pre>
        </div>

        <p className="pn-own-note">Los pagos que necesitan tu firma llegan como un link para aprobar.</p>

        <button type="button" className="pn-own-demo" onClick={onDemo}>
          Ver la demo
        </button>
      </div>
    </section>
  );
}
