import { useEffect, useState } from "react";
import "@fontsource/instrument-serif/400.css";
import "./landing.css";
import { useLaceWallet } from "./wallet/useLaceWallet";
import { type Lang, useLang } from "./lib/lang";

const MCP_VERSION = "0.5.2";
const REPO = "https://github.com/DecoudJuan/ulysses";
// On the public site the demo lives on its own domain; locally it is /app.
const DEMO = import.meta.env.MODE === "landing" ? "https://demo-ulysses-wallet.pages.dev/" : "/app";
const CREATE_URL = import.meta.env.MODE === "landing" ? "https://demo-ulysses-wallet.pages.dev/crear" : "/crear";

const CONFIG = `{
  "mcpServers": {
    "ulysses": {
      "command": "npx",
      "args": ["-y", "ulysses-wallet@${MCP_VERSION}"]
    }
  }
}`;

const T = {
  es: {
    nav: { how: "Cómo funciona", why: "Por qué", agent: "Para tu agente", code: "Código" },
    enter: "Abrir la app",
    connecting: "Conectando…",
    goWallet: "Abrir la app",
    installLace: "Instalar Lace",
    kicker: "Wallet para agentes de IA · Cardano",
    title: ["Tu agente paga solo.", "El contrato le pone los límites."],
    lead: "Como Ulises atado al mástil: el agente navega, compra y paga servicios por su cuenta, pero no puede pasar los topes, pagarle a quien no está en la lista ni saltearse tu firma. Lo frena la cadena, no una promesa.",
    demo: "Probar la demo",
    wrongNet: "Cambiá Lace a la red Preprod para entrar.",
    howKicker: "Cómo funciona",
    howTitle: "Tres partes, una sola regla: el agente no decide los límites.",
    steps: [
      ["Vos escribís el contrato", "Elegís cláusulas de un catálogo auditado: tope por hora, comercios permitidos, tope por pago, horario, tu firma para pagos grandes. Cada cambio se firma con tu Lace."],
      ["El agente paga por su cuenta", "Con su propia llave, sin pedirte permiso para cada compra. Paga servicios que cobran con x402 y deja el comprobante de cada pago en la cadena."],
      ["La cadena dice que no", "Si el agente se equivoca o alguien lo engaña con un prompt, el pago no sale: los validadores lo rechazan antes de que se mueva un solo ADA. Y lo congelás con un toque."],
    ],
    sirens: "Las sirenas existen: una página, un mail o un dato con una orden escondida. El agente puede escucharlas; el contrato no.",
    whyKicker: "Por qué un contrato",
    whyTitle: "Darle una tarjeta a un agente es confiar en que se porte bien.",
    card: "Un agente con tarjeta",
    cardItems: [
      "Los límites viven en un prompt que se puede reescribir.",
      "Un texto escondido en una página puede ordenarle que pague.",
      "Te enterás del gasto cuando llega el resumen.",
      "Frenarlo es llamar al banco.",
      "Cada servicio pide su propia cuenta y su clave.",
    ],
    withUs: "Un agente con Ulysses",
    withItems: [
      "Los límites son validadores en la cadena: el agente no los puede tocar.",
      "Un pago fuera de las reglas no sale, lo diga quien lo diga.",
      "Cada pago queda en la cadena con su comprobante, al momento.",
      "Lo congelás con un toque desde tu Lace.",
      "Paga servicios con x402: sin cuentas, sin claves por servicio.",
    ],
    agentKicker: "Para tu agente",
    agentTitle: "Conectalo a Claude, o a cualquier cliente MCP.",
    agentLead: "El servidor MCP solo tiene la llave del agente: puede pagar dentro de las reglas, nunca cambiarlas. Lo creás una vez y queda en tu máquina.",
    step1: "1. Creá la llave del agente",
    step2: "2. Sumalo a Claude Desktop o Claude Code",
    copy: "Copiar",
    copied: "Copiado",
    createNote: "¿Querés tu propia wallet? npx -y ulysses-wallet create la crea con tu Lace como dueña y deja al agente pagando desde ella. El asistente te arma el comando con tus reglas.",
    createCta: "Crear mi wallet",
    npmNote: "Paquete ulysses-wallet en npm, publicado con procedencia verificable desde el repositorio. Funciona hoy en la red de pruebas Preprod.",
    closing: "Atalo al mástil antes de zarpar.",
    seeCode: "Ver el código",
    foot: "Ulysses · Cardano DevX Hackathon 2026 · Red de pruebas Preprod",
    legal: { privacy: "Privacidad", terms: "Términos", cookies: "Cookies" },
    rows: [
      ["Dónde viven los límites", "En un prompt que se puede reescribir", "En validadores en la cadena"],
      ["Una orden escondida en una página", "Puede hacerlo pagar", "El pago no sale"],
      ["Cuándo te enterás", "Cuando llega el resumen", "Al momento, con comprobante"],
      ["Cómo lo frenás", "Llamando al banco", "Un toque desde tu Lace"],
      ["Servicios", "Una cuenta y una clave por servicio", "x402: paga sin cuentas"],
    ],
    colAspect: "",
    toolsTitle: "Lo que el agente puede hacer",
    tools: [
      ["ulysses_status", "Saldo, lo que queda del período y las cláusulas vigentes."],
      ["ulysses_rules", "Las reglas tal como están en la cadena."],
      ["ulysses_quote", "Si un pago saldría, y por qué no. No envía nada."],
      ["ulysses_history", "Lo que hizo la wallet: pagos, rechazos y cambios."],
      ["ulysses_pay", "Paga a un comercio, dentro de las reglas."],
      ["ulysses_fetch", "Usa un servicio pago por x402."],
      ["ulysses_request_approval", "Te pide que apruebes un pago grande."],
      ["ulysses_freeze", "Congela la wallet. Solo vos la descongelás."],
    ],
    techKicker: "Detalles técnicos",
    techTitle: "Validadores en Aiken, pagos por x402 y 53 ataques escritos con su test.",
    techLead: "Cómo se verifica cada pago, qué controla cada cláusula, la revisión de seguridad y el servidor MCP.",
    techCta: "Leer los detalles técnicos",
    footProduct: "Producto",
    footProject: "Proyecto",
    footLegal: "Legal",
  },
  en: {
    nav: { how: "How it works", why: "Why", agent: "For your agent", code: "Code" },
    enter: "Open the app",
    connecting: "Connecting…",
    goWallet: "Open the app",
    installLace: "Install Lace",
    kicker: "A wallet for AI agents · Cardano",
    title: ["Your agent pays on its own.", "The contract sets the limits."],
    lead: "Like Ulysses tied to the mast: the agent sails, buys and pays for services by itself, but it cannot go over its caps, pay anyone off the list or skip your signature. The chain stops it, not a promise.",
    demo: "Try the demo",
    wrongNet: "Switch Lace to the Preprod network to sign in.",
    howKicker: "How it works",
    howTitle: "Three parts, one rule: the agent does not set its own limits.",
    steps: [
      ["You write the contract", "Pick clauses from an audited catalog: hourly cap, allowed merchants, per-payment cap, opening hours, your signature for large payments. Every change is signed with your Lace."],
      ["The agent pays on its own", "With its own key, without asking you for each purchase. It pays services that charge over x402 and leaves an on-chain receipt for every payment."],
      ["The chain says no", "If the agent gets it wrong or a prompt tricks it, the payment does not go out: the validators refuse it before a single ADA moves. And you freeze it with one tap."],
    ],
    sirens: "The sirens are real: a web page, an email or a data feed with a hidden order. The agent may hear them; the contract does not.",
    whyKicker: "Why a contract",
    whyTitle: "Giving an agent a card means trusting it to behave.",
    card: "An agent with a card",
    cardItems: [
      "The limits live in a prompt that can be rewritten.",
      "Hidden text on a page can tell it to pay.",
      "You find out about the spending when the statement arrives.",
      "Stopping it means calling the bank.",
      "Every service wants its own account and key.",
    ],
    withUs: "An agent with Ulysses",
    withItems: [
      "The limits are validators on the chain: the agent cannot touch them.",
      "A payment outside the rules does not go out, whoever asks for it.",
      "Every payment is on chain with its receipt, right away.",
      "You freeze it with one tap from your Lace.",
      "It pays services over x402: no accounts, no per-service keys.",
    ],
    agentKicker: "For your agent",
    agentTitle: "Plug it into Claude, or any MCP client.",
    agentLead: "The MCP server only holds the agent key: it can pay within the rules, never change them. You create it once and it stays on your machine.",
    step1: "1. Create the agent key",
    step2: "2. Add it to Claude Desktop or Claude Code",
    copy: "Copy",
    copied: "Copied",
    createNote: "Want your own wallet? npx -y ulysses-wallet create deploys one owned by your Lace and points the agent at it. The wizard builds the command with your rules.",
    createCta: "Create my wallet",
    npmNote: "The ulysses-wallet package on npm, published with verifiable provenance from the repository. It runs today on the Preprod test network.",
    closing: "Tie it to the mast before you set sail.",
    seeCode: "See the code",
    foot: "Ulysses · Cardano DevX Hackathon 2026 · Preprod test network",
    legal: { privacy: "Privacy", terms: "Terms", cookies: "Cookies" },
    rows: [
      ["Where the limits live", "In a prompt that can be rewritten", "In validators on the chain"],
      ["A hidden order on a web page", "Can make it pay", "The payment does not go out"],
      ["When you find out", "When the statement arrives", "Right away, with a receipt"],
      ["How you stop it", "Calling the bank", "One tap from your Lace"],
      ["Services", "One account and key per service", "x402: pays without accounts"],
    ],
    colAspect: "",
    toolsTitle: "What the agent can do",
    tools: [
      ["ulysses_status", "Balance, what is left this period and the clauses in force."],
      ["ulysses_rules", "The rules as they are on chain right now."],
      ["ulysses_quote", "Whether a payment would go through, and why not. Sends nothing."],
      ["ulysses_history", "What the wallet did: payments, refusals and changes."],
      ["ulysses_pay", "Pays a merchant, inside the rules."],
      ["ulysses_fetch", "Uses a paid service over x402."],
      ["ulysses_request_approval", "Asks you to approve a large payment."],
      ["ulysses_freeze", "Freezes the wallet. Only you unfreeze it."],
    ],
    techKicker: "Technical details",
    techTitle: "Aiken validators, x402 payments and 53 attacks written down with their tests.",
    techLead: "How every payment is checked, what each clause enforces, the security review and the MCP server.",
    techCta: "Read the technical details",
    footProduct: "Product",
    footProject: "Project",
    footLegal: "Legal",
  },
} as const;

function CopyBlock({ label, text, copy, copied }: { label: string; text: string; copy: string; copied: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="lp-code">
      <div className="lp-code-head">
        <span>{label}</span>
        <button
          onClick={() => {
            void navigator.clipboard.writeText(text).then(() => {
              setDone(true);
              setTimeout(() => setDone(false), 1600);
            });
          }}
        >
          {done ? copied : copy}
        </button>
      </div>
      <pre>{text}</pre>
    </div>
  );
}

export function LangSwitch({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <div className={`lp-lang is-${lang}`} role="group" aria-label="Language / Idioma">
      <span className="lp-lang-thumb" aria-hidden="true" />
      {(["en", "es"] as const).map((l) => (
        <button key={l} aria-pressed={lang === l} className={lang === l ? "is-on" : ""} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

/** The public face: what Ulysses is, a way in with Lace, the demo and the MCP server. */
export function Landing() {
  const { state, connect } = useLaceWallet();
  const { lang, setLang } = useLang();
  const t = T[lang];

  // The nav sits in the hero at the top and turns into a floating bar once you scroll.
  const [floating, setFloating] = useState(false);
  // Scrolling down hides the brand name (only the logo stays); scrolling up brings it back.
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setFloating(y > 60);
      // The brand name only shows at the very top.
      setCompact(y > 60);
      // "Why a contract" grows as it comes into view: 0 when its top reaches the bottom
      // of the screen, 1 when it is 55% of the screen up. Works in every browser.
      const card = document.getElementById("por-que");
      if (card) {
        const vh = window.innerHeight;
        const top = card.getBoundingClientRect().top;
        const p = Math.min(1, Math.max(0, (vh - top) / (vh * 0.55)));
        card.style.setProperty("--grow", p.toFixed(3));
      }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Blocks marked data-reveal rise into place the first time they enter the screen.
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>("[data-reveal]");
    if (!("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
      },
      { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [lang]);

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

  const laceLabel = state.status === "connected" ? t.goWallet : state.status === "connecting" ? t.connecting : t.enter;

  return (
    <div className="lp">
      <div className={`lp-navbar${floating ? " is-floating" : ""}${compact ? " is-compact" : ""}`}>
        <nav className="lp-nav">
          <div className="lp-links">
            <a href="#como">{t.nav.how}</a>
            <a href="#por-que">{t.nav.why}</a>
            <a href="#agente">{t.nav.agent}</a>
            <a href="/technical">{t.techKicker}</a>
            <a href={REPO} target="_blank" rel="noreferrer">
              {t.nav.code}
            </a>
          </div>
          <a className="lp-brand" href="/">
            <img src="/brand/ulysses-64.png" alt="" width={28} height={28} />
            <span className="lp-brand-name">ulysses</span>
          </a>
          <div className="lp-nav-right">
            <LangSwitch lang={lang} setLang={setLang} />
            {state.status === "unavailable" ? (
              <a className="lp-pill" href="https://www.lace.io" target="_blank" rel="noreferrer">
                {t.installLace}
              </a>
            ) : (
              <button className="lp-pill" onClick={enter} disabled={state.status === "connecting"}>
                {laceLabel}
                <span className="lp-pill-dot" aria-hidden="true">
                  <svg width="12" height="12" viewBox="0 0 12 12">
                    <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
                  </svg>
                </span>
              </button>
            )}
          </div>
        </nav>
      </div>
      <header className="lp-hero-wrap">
        <div className="lp-hero-photo" aria-hidden="true" />

        <div className="lp-hero">
          <span className="lp-kicker">{t.kicker}</span>
          <h1 key={lang} aria-label={`${t.title[0]} ${t.title[1]}`}>
            {[t.title[0], t.title[1]].map((line, li) => (
              <span className="lp-line" key={li} aria-hidden="true">
                {line.split(" ").map((w, wi) => (
                  <span key={wi}>
                    <span className="lp-word" style={{ animationDelay: `${120 + (li * 6 + wi) * 70}ms` }}>
                      {w}
                    </span>{" "}
                  </span>
                ))}
              </span>
            ))}
          </h1>
          <p>{t.lead}</p>
          <div className="lp-cta">
            <a className="lp-btn lp-btn-light" href={DEMO}>
              {t.demo}
            </a>
          </div>
          {state.status === "wrong-network" && <p className="lp-error">{t.wrongNet}</p>}
        </div>
        <a className="lp-scroll" href="#como" aria-label={t.howKicker}>
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
      </header>

      <section id="como" className="lp-light">
        <div className="lp-inner">
          <span className="lp-kicker">{t.howKicker}</span>
          <h2 data-reveal>{t.howTitle}</h2>
          <div className="lp-grid3" data-reveal>
            {t.steps.map(([h, p], i) => (
              <article className="lp-card" key={h}>
                <span className="lp-n">0{i + 1}</span>
                <h3>{h}</h3>
                <p>{p}</p>
              </article>
            ))}
          </div>
          <figure className="lp-photo-card" data-reveal>
            <picture>
            <source srcSet="/landing/sirenas.webp" type="image/webp" />
            <img src="/landing/sirenas.jpg" alt="" width={1344} height={756} loading="lazy" />
          </picture>
            <figcaption>{t.sirens}</figcaption>
          </figure>
        </div>
      </section>

      <section id="por-que" className="lp-dark">
        <div className="lp-inner">
          <span className="lp-kicker">{t.whyKicker}</span>
          <h2 data-reveal>{t.whyTitle}</h2>
          <div className="lp-compare-table" role="table" data-reveal>
            <div className="lp-ct-row lp-ct-head" role="row">
              <span role="columnheader">{t.colAspect}</span>
              <span role="columnheader">{t.card}</span>
              <span role="columnheader" className="lp-ct-us">{t.withUs}</span>
            </div>
            {t.rows.map(([k, a, b]) => (
              <div className="lp-ct-row" role="row" key={k}>
                <span role="cell" className="lp-ct-k">{k}</span>
                <span role="cell" className="lp-ct-a" data-label={t.card}>{a}</span>
                <span role="cell" className="lp-ct-b" data-label={t.withUs}>{b}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="agente" className="lp-light">
        <div className="lp-inner lp-split">
          <div>
            <span className="lp-kicker">{t.agentKicker}</span>
            <h2 data-reveal>{t.agentTitle}</h2>
            <p className="lp-lead">{t.agentLead}</p>
            <div className="lp-codes" data-reveal>
              <CopyBlock label={t.step1} text="npx -y ulysses-wallet init" copy={t.copy} copied={t.copied} />
              <CopyBlock label={t.step2} text={CONFIG} copy={t.copy} copied={t.copied} />
            </div>
            <p className="lp-note">
              {t.createNote} <a href={CREATE_URL}>{t.createCta}</a>
            </p>
            <p className="lp-note">
              <a href="https://www.npmjs.com/package/ulysses-wallet" target="_blank" rel="noreferrer">
                {t.npmNote}
              </a>
            </p>
          </div>
          <picture>
            <source srcSet="/landing/fondo.webp" type="image/webp" />
            <img className="lp-side-photo" src="/landing/fondo.jpg" alt="" width={1344} height={756} loading="lazy" />
          </picture>
        </div>
        <div className="lp-inner lp-tools-wrap">
          <h3 className="lp-subtitle">{t.toolsTitle}</h3>
          <div className="lp-tools" data-reveal>
            {t.tools.map(([name, what]) => (
              <div className="lp-tool" key={name}>
                <code>{name}</code>
                <p>{what}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-dark lp-tech">
        <div className="lp-inner">
          <span className="lp-kicker">{t.techKicker}</span>
          <h2 data-reveal>{t.techTitle}</h2>
          <p className="lp-lead">{t.techLead}</p>
          <div className="lp-cta lp-cta-left">
            <a className="lp-btn lp-btn-light" href="/technical">
              {t.techCta}
            </a>
          </div>
        </div>
      </section>

      <section className="lp-closing">
        <picture>
            <source srcSet="/landing/mastil.webp" type="image/webp" />
            <img className="lp-closing-photo" src="/landing/mastil.jpg" alt="" width={1344} height={756} loading="lazy" />
          </picture>
        <div className="lp-closing-body" data-reveal>
          <h2>{t.closing}</h2>
          <div className="lp-cta">
            <a className="lp-btn lp-btn-light" href={DEMO}>
              {t.demo}
            </a>
            <a className="lp-btn lp-btn-ghost" href={REPO} target="_blank" rel="noreferrer">
              {t.seeCode}
            </a>
          </div>
        </div>
      </section>

      <footer className="lp-foot">
        <div className="lp-foot-cols">
          <div className="lp-foot-brand">
            <span className="lp-brand">
              <img src="/brand/ulysses-64.png" alt="" width={28} height={28} />
              ulysses
            </span>
            <p>{t.foot}</p>
          </div>
          <div>
            <h4>{t.footProduct}</h4>
            <a href={DEMO}>{t.demo}</a>
            <a href="#agente">{t.nav.agent}</a>
            <a href="/technical">{t.techKicker}</a>
          </div>
          <div>
            <h4>{t.footProject}</h4>
            <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
            <a href="https://www.npmjs.com/package/ulysses-wallet" target="_blank" rel="noreferrer">npm</a>
          </div>
          <div>
            <h4>{t.footLegal}</h4>
            <a href="/privacidad">{t.legal.privacy}</a>
            <a href="/terminos">{t.legal.terms}</a>
            <a href="/cookies">{t.legal.cookies}</a>
          </div>
        </div>
        <div className="lp-wordmark" aria-hidden="true" data-reveal>
          {"ULYSSES".split("").map((ch, i) => (
            <span key={i} style={{ transitionDelay: `${i * 70}ms` }}>
              {ch}
            </span>
          ))}
        </div>
      </footer>
    </div>
  );
}
