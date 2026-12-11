import { useEffect, useState } from "react";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "./landing.css";
import { useLaceWallet } from "./wallet/useLaceWallet";

const MCP_VERSION = "0.3.0";
const REPO = "https://github.com/DecoudJuan/ulysses";
// On the public site the demo lives on its own domain; locally it is /app.
const DEMO = import.meta.env.MODE === "landing" ? "https://demo-ulysses-wallet.pages.dev/" : "/app";

const CONFIG = `{
  "mcpServers": {
    "ulysses": {
      "command": "npx",
      "args": ["-y", "ulysses-wallet@${MCP_VERSION}"]
    }
  }
}`;

function CopyBlock({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="lp-code">
      <div className="lp-code-head">
        <span>{label}</span>
        <button
          onClick={() => {
            void navigator.clipboard.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            });
          }}
        >
          {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
      <pre>{text}</pre>
    </div>
  );
}

/** The public face: what Ulysses is, a way in with Lace, the demo and the MCP server. */
export function Landing() {
  const { state, connect } = useLaceWallet();

  // The page renders after the browser looked for #section: scroll to it now.
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);

  async function enter() {
    // Lace authorises each site on its own: the demo connects itself on arrival.
    if (import.meta.env.MODE === "landing") {
      location.assign(`${DEMO}?lace=1`);
      return;
    }
    if (state.status !== "connected") await connect();
    location.assign(DEMO);
  }

  const laceLabel =
    state.status === "connected"
      ? "Ir a mi wallet"
      : state.status === "connecting"
        ? "Conectando…"
        : state.status === "unavailable"
          ? "Instalá Lace para entrar"
          : "Entrar con Lace";

  return (
    <div className="lp">
      <div className="lp-ocean" aria-hidden="true">
        <span className="ray r1" />
        <span className="ray r2" />
        <span className="ray r3" />
        <span className="ray r4" />
        <span className="ray r5" />
        <span className="lp-grain" />
      </div>

      <nav className="lp-nav">
        <div className="lp-links">
          <a href="#como">Cómo funciona</a>
          <a href="#agente">Para tu agente</a>
          <a href={REPO} target="_blank" rel="noreferrer">
            Código
          </a>
        </div>
        <a className="lp-brand" href="/">
          <img src="/brand/ulysses-64.png" alt="" width={28} height={28} />
          ulysses
        </a>
        <div className="lp-nav-right">
          {state.status === "unavailable" ? (
            <a
              className="lp-pill"
              href="https://www.lace.io"
              target="_blank"
              rel="noreferrer"
            >
              Instalar Lace
            </a>
          ) : (
            <button
              className="lp-pill"
              onClick={enter}
              disabled={state.status === "connecting"}
            >
              {laceLabel}
              <span className="lp-pill-dot" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 12 12">
                  <path
                    d="M4 2l4 4-4 4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  />
                </svg>
              </span>
            </button>
          )}
        </div>
      </nav>

      <header className="lp-hero">
        <span className="lp-kicker">Wallet para agentes de IA · Cardano</span>
        <h1>
          Tu agente paga solo.
          <br />
          El contrato le pone los límites.
        </h1>
        <p>
          Como Ulises atado al mástil: el agente navega, compra y paga servicios
          por su cuenta, pero no puede pasar los topes, pagarle a quien no está
          en la lista ni saltearse tu firma. Lo frena la cadena, no una promesa.
        </p>
        <div className="lp-cta">
          <a className="lp-btn lp-btn-primary" href={DEMO}>
            Probar la demo
          </a>
          {state.status !== "unavailable" && (
            <button
              className="lp-btn"
              onClick={enter}
              disabled={state.status === "connecting"}
            >
              {laceLabel}
            </button>
          )}
        </div>
        {state.status === "error" && (
          <p className="lp-error">{state.message}</p>
        )}
        {state.status === "wrong-network" && (
          <p className="lp-error">Cambiá Lace a la red Preprod para entrar.</p>
        )}
      </header>

      <div className="lp-band band-sirenas">
        <section id="como" className="lp-section">
          <span className="lp-kicker">Cómo funciona</span>
          <h2>Tres partes, una sola regla: el agente no decide los límites.</h2>
          <div className="lp-steps">
            <article>
              <span className="lp-n">01</span>
              <h3>Vos escribís el contrato</h3>
              <p>
                Elegís cláusulas de un catálogo auditado: tope por hora,
                comercios permitidos, tope por pago, tu firma para pagos
                grandes. Cada cambio se firma con tu Lace.
              </p>
            </article>
            <article>
              <span className="lp-n">02</span>
              <h3>El agente paga por su cuenta</h3>
              <p>
                Con su propia llave, sin pedirte permiso para cada compra. Paga
                servicios que cobran con x402 y te deja el comprobante de cada
                pago en la cadena.
              </p>
            </article>
            <article>
              <span className="lp-n">03</span>
              <h3>La cadena dice que no</h3>
              <p>
                Si el agente se equivoca o alguien lo engaña con un prompt, el
                pago no sale: los validadores lo rechazan antes de que se mueva
                un solo ADA. Y lo congelás con un toque.
              </p>
            </article>
          </div>
        </section>
      </div>

      <div className="lp-band band-mastil">
        <section className="lp-section">
          <span className="lp-kicker">Por qué un contrato</span>
          <h2>
            Darle una tarjeta a un agente es confiar en que{" "}
            se porte bien.
          </h2>
          <div className="lp-compare">
            <div>
              <h3>Un agente con tarjeta</h3>
              <ol>
                <li>Los límites viven en un prompt que se puede reescribir.</li>
                <li>
                  Un texto escondido en una página puede ordenarle que pague.
                </li>
                <li>Te enterás del gasto cuando llega el resumen.</li>
                <li>Frenarlo es llamar al banco.</li>
                <li>Cada servicio pide su propia cuenta y su clave.</li>
              </ol>
            </div>
            <div className="is-with">
              <h3>Un agente con Ulysses</h3>
              <ol>
                <li>
                  Los límites son validadores en la cadena: el agente no los
                  puede tocar.
                </li>
                <li>
                  Un pago fuera de las reglas no sale, lo diga quien lo diga.
                </li>
                <li>
                  Cada pago queda en la cadena con su comprobante, al momento.
                </li>
                <li>Lo congelás con un toque desde tu Lace.</li>
                <li>
                  Paga servicios con x402: sin cuentas, sin claves por servicio.
                </li>
              </ol>
            </div>
          </div>
        </section>
      </div>

      <div className="lp-band band-fondo">
        <section id="agente" className="lp-section">
          <span className="lp-kicker">Para tu agente</span>
          <h2>Conectalo a Claude, o a cualquier cliente MCP.</h2>
          <p className="lp-lead">
            El servidor MCP sólo tiene la llave del agente: puede pagar dentro
            de las reglas, nunca cambiarlas. Lo creás una vez y queda en tu
            máquina.
          </p>
          <div className="lp-codes">
            <CopyBlock
              label="1. Creá la llave del agente"
              text="npx -y ulysses-wallet init"
            />
            <CopyBlock
              label="2. Sumalo a Claude Desktop o Claude Code"
              text={CONFIG}
            />
          </div>
          <p className="lp-note">
            Paquete{" "}
            <a href="https://www.npmjs.com/package/ulysses-wallet">
              ulysses-wallet
            </a>{" "}
            en npm, publicado con procedencia verificable desde el repositorio.
            Funciona hoy en la red de pruebas Preprod.
          </p>
        </section>
      </div>

      <div className="lp-band band-horizonte lp-closing">
        <h2>Atalo al mástil antes de zarpar.</h2>
        <div className="lp-cta">
          <a className="lp-btn lp-btn-primary" href={DEMO}>
            Probar la demo
          </a>
          <a className="lp-btn" href={REPO} target="_blank" rel="noreferrer">
            Ver el código
          </a>
        </div>
      </div>

      <footer className="lp-foot">
        <span>Ulysses · Cardano DevX Hackathon 2026 · Red de pruebas Preprod</span>
        <nav className="lp-legal">
          <a href="/privacidad">Privacidad</a>
          <a href="/terminos">Términos</a>
          <a href="/cookies">Cookies</a>
        </nav>
        <a href={REPO} target="_blank" rel="noreferrer">
          github.com/DecoudJuan/ulysses
        </a>
      </footer>
    </div>
  );
}
