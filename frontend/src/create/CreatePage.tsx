import { useEffect, useMemo, useRef, useState } from "react";
import { MeshWallet } from "@meshsdk/core";
import { bindPendingAgentKey, pendingAgentKey } from "../wallet/agentKeyStore";
import "../App.css";
import "../theme-cards.css";
import "./create.css";
import { useLaceWallet } from "../wallet/useLaceWallet";
import { WalletConnect } from "../components/WalletConnect";
import { validateMerchantAddress } from "../lib/address";
import { shortAddress } from "../lib/format";
import { getChainProvider } from "../ulysses/provider";
import { ownVerifiedWallets } from "../ulysses/registry";
import { keyHashOf } from "../ulysses/useOwnWallets";
import {
  APPROVAL_OPTIONS,
  buildCreateCommand,
  CAP_OPTIONS,
  DEFAULT_RULES,
  MAX_DEPOSIT_ADA,
  MERCHANT_NAME,
} from "./command";

const FAUCET_URL = "https://docs.cardano.org/cardano-testnets/tools/faucet";
const POLL_MS = 10_000;
type Step = 1 | 2 | 3 | 4;
type Row = { name: string; address: string };

const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: "Conectá Lace" },
  { n: 2, label: "Elegí las reglas" },
  { n: 3, label: "Corré el comando" },
  { n: 4, label: "Abrí tu wallet" },
];

/** Errors of a merchant row, or null when it is fine. Empty rows are ignored. */
function rowError(row: Row, others: Row[]): string | null {
  if (!row.name.trim() && !row.address.trim()) return null;
  if (!MERCHANT_NAME.test(row.name.trim())) return "El nombre va sin espacios: letras, números y guiones (ej. clima-api).";
  if (others.some((o) => o.name.trim().toLowerCase() === row.name.trim().toLowerCase())) return "Ese nombre ya está en la lista.";
  const check = validateMerchantAddress(row.address, {
    excludedAddresses: [],
    existingMerchants: others.map((o) => o.address),
  });
  return check.ok ? null : check.reason;
}

/**
 * /crear: create your own Ulysses wallet. The browser never builds or signs
 * anything here: it fills in the `ulysses-wallet create` command (the deploy
 * needs ~450 tADA and about 17 transactions, which a terminal does better),
 * then waits until the wallet shows up in the registry and verifies on chain.
 */
export function CreatePage() {
  const { state: lace, connect } = useLaceWallet();
  const [step, setStep] = useState<Step>(1);
  const [capAda, setCapAda] = useState(DEFAULT_RULES.capAda);
  const [approvalAda, setApprovalAda] = useState<number | null>(DEFAULT_RULES.approvalAda);
  const [deposit, setDeposit] = useState(String(DEFAULT_RULES.depositAda));
  const [rows, setRows] = useState<Row[]>([]);
  const [copied, setCopied] = useState(false);
  const [found, setFound] = useState<string | null>(null);
  const [checks, setChecks] = useState(0);
  // The agent key, made in this browser: only its address goes in the command.
  // undefined while it is being made, null if it could not be (the CLI makes one).
  const [agentAddress, setAgentAddress] = useState<string | null | undefined>(undefined);
  const [boundHere, setBoundHere] = useState(false);

  const owner = lace.status === "connected" ? lace.address : null;
  const ownerKeyHash = keyHashOf(owner);

  const rowErrors = rows.map((r, i) => rowError(r, rows.filter((_, j) => j !== i)));
  const depositAda = /^\d+$/.test(deposit.trim()) ? Number(deposit.trim()) : NaN;
  const depositError =
    Number.isInteger(depositAda) && depositAda >= 0 && depositAda <= MAX_DEPOSIT_ADA
      ? null
      : `Un número entero de tADA, de 0 a ${MAX_DEPOSIT_ADA}.`;
  const rulesOk = !depositError && rowErrors.every((e) => e === null);

  useEffect(() => {
    if (!ownerKeyHash) return;
    let cancelled = false;
    setAgentAddress(undefined);
    pendingAgentKey(localStorage, ownerKeyHash, () => MeshWallet.brew() as string[])
      .then((pub) => !cancelled && setAgentAddress(pub.address))
      .catch((err) => {
        console.error("ulysses: could not make the agent key here:", err);
        if (!cancelled) setAgentAddress(null);
      });
    return () => {
      cancelled = true;
    };
  }, [ownerKeyHash]);

  const command = useMemo(() => {
    if (!owner || !rulesOk || agentAddress === undefined) return null;
    try {
      return buildCreateCommand(
        owner,
        {
          capAda,
          approvalAda,
          depositAda,
          merchants: rows.filter((r) => r.name.trim() || r.address.trim()),
        },
        undefined,
        agentAddress ?? undefined,
      );
    } catch {
      return null;
    }
  }, [owner, rulesOk, capAda, approvalAda, depositAda, rows, agentAddress]);

  // Lace disconnected or switched account midway: back to the start.
  useEffect(() => {
    if (!ownerKeyHash && step > 1) setStep(1);
  }, [ownerKeyHash, step]);

  // The wallets this Lace had before the command, read when the command is
  // shown; step 4 waits for one that is not among them.
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (step !== 3 || !ownerKeyHash || known.current) return;
    ownVerifiedWallets(ownerKeyHash, getChainProvider())
      .then((wallets) => {
        known.current ??= new Set(wallets.map((w) => String(w.scripts.walletAddress)));
      })
      .catch(() => {});
  }, [step, ownerKeyHash]);

  // Step 4: poll the registry for the new wallet.
  useEffect(() => {
    if (step !== 4 || !ownerKeyHash) return;
    let cancelled = false;
    let timer = 0;
    const tick = async () => {
      try {
        const wallets = await ownVerifiedWallets(ownerKeyHash, getChainProvider());
        if (cancelled) return;
        const addresses = wallets.map((w) => String(w.scripts.walletAddress));
        // No snapshot (it failed): anything created in the last three hours is new.
        known.current ??= new Set(
          wallets
            .filter((w) => !w.deployedAt || Date.now() - Date.parse(w.deployedAt) > 3 * 3_600_000)
            .map((w) => String(w.scripts.walletAddress)),
        );
        const fresh = addresses.find((a) => !known.current!.has(a));
        if (fresh) {
          // The key this browser made becomes that wallet's: its chat works right away.
          const record = wallets.find((w) => String(w.scripts.walletAddress) === fresh)!;
          setBoundHere(
            bindPendingAgentKey(localStorage, ownerKeyHash, {
              walletAddress: fresh,
              agentKeyHash: record.deployment.agentKeyHash,
            }),
          );
          setFound(fresh);
          return;
        }
      } catch (err) {
        console.error("ulysses: registry poll failed:", err);
      }
      if (!cancelled) {
        setChecks((c) => c + 1);
        timer = window.setTimeout(tick, POLL_MS);
      }
    };
    tick();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [step, ownerKeyHash]);

  async function copy() {
    if (!command) return;
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      // The text stays selectable.
    }
  }

  return (
    <div className="app">
      <header className="app-header glass">
        <a className="brand" href="/" title="Volver a la demo">
          <img className="brand-logo" src="/brand/ulysses-256.png" alt="" width={44} height={44} />
          <div>
            <h1>Crear tu wallet</h1>
            <span className="brand-tag">Tu agente paga solo; tu Lace pone los límites</span>
          </div>
        </a>
        <div className="app-header-right">
          <WalletConnect state={lace} onConnect={() => connect()} walletAddress={null} />
        </div>
      </header>

      <main className="cw">
        <ol className="cw-steps" aria-label="Pasos">
          {STEPS.map((s) => (
            <li key={s.n} className={s.n === step ? "is-current" : s.n < step ? "is-done" : ""} aria-current={s.n === step ? "step" : undefined}>
              <span className="cw-step-n num">{s.n}</span>
              {s.label}
            </li>
          ))}
        </ol>

        <section className="cw-card glass">
          {step === 1 && (
            <>
              <h2>Conectá tu Lace</h2>
              <p>
                La wallet va a ser tuya: solo tu Lace puede cambiar sus reglas, aprobar los pagos grandes y cerrarla.
                Usá Lace en la red Preprod.
              </p>
              {lace.status === "connected" ? (
                <p className="cw-ok">
                  Conectado: <span className="mono">{shortAddress(lace.address)}</span>
                </p>
              ) : lace.status === "unavailable" ? (
                <p>
                  No encontramos Lace en este navegador.{" "}
                  <a href="https://www.lace.io" target="_blank" rel="noreferrer">
                    Instalalo desde lace.io
                  </a>{" "}
                  y recargá la página.
                </p>
              ) : lace.status === "wrong-network" ? (
                <p className="cw-error">Lace está en otra red. Cambiala a Preprod en la configuración de Lace y conectá de nuevo.</p>
              ) : lace.status === "error" ? (
                <p className="cw-error">{lace.message}</p>
              ) : null}
              <div className="cw-actions">
                {lace.status === "connected" && ownerKeyHash ? (
                  <button className="btn btn-primary" onClick={() => setStep(2)}>
                    Seguir
                  </button>
                ) : (
                  <button
                    className="btn btn-primary"
                    onClick={() => connect()}
                    disabled={lace.status === "connecting" || lace.status === "unavailable"}
                  >
                    {lace.status === "connecting" ? "Conectando…" : "Conectar Lace"}
                  </button>
                )}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h2>Elegí las reglas</h2>
              <p>Las hace cumplir el contrato, no el agente. Podés cambiarlas después desde la web, con tu Lace.</p>

              <div className="cw-field">
                <label htmlFor="cw-cap">Tope por día</label>
                <select id="cw-cap" value={capAda} onChange={(e) => setCapAda(Number(e.target.value))}>
                  {CAP_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n} tADA
                    </option>
                  ))}
                </select>
                <span className="cw-help">Lo máximo que el agente puede gastar en un día.</span>
              </div>

              <div className="cw-field">
                <label htmlFor="cw-approval">Pedir tu firma para pagos de más de</label>
                <select
                  id="cw-approval"
                  value={approvalAda ?? "off"}
                  onChange={(e) => setApprovalAda(e.target.value === "off" ? null : Number(e.target.value))}
                >
                  {APPROVAL_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n} tADA
                    </option>
                  ))}
                  <option value="off">Nunca</option>
                </select>
                <span className="cw-help">Arriba de ese monto, el pago espera a que lo apruebes con Lace.</span>
              </div>

              <div className="cw-field">
                <label htmlFor="cw-deposit">Presupuesto inicial</label>
                <div className="cw-input-unit">
                  <input
                    id="cw-deposit"
                    inputMode="numeric"
                    value={deposit}
                    onChange={(e) => setDeposit(e.target.value)}
                    aria-invalid={depositError !== null}
                    aria-describedby="cw-deposit-help"
                  />
                  <span>tADA</span>
                </div>
                <span id="cw-deposit-help" className={depositError ? "cw-help cw-error" : "cw-help"}>
                  {depositError ?? "Lo que entra a la wallet al crearla. Después podés depositar más."}
                </span>
              </div>

              <fieldset className="cw-field">
                <legend>Comercios permitidos (opcional)</legend>
                <span className="cw-help">
                  Si armás la lista, el agente solo le puede pagar a esas direcciones. Sin lista, le paga a cualquiera,
                  siempre dentro del tope.
                </span>
                {rows.map((row, i) => (
                  <div key={i} className="cw-merchant">
                    <input
                      aria-label={`Nombre del comercio ${i + 1}`}
                      placeholder="clima-api"
                      value={row.name}
                      onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
                    />
                    <input
                      aria-label={`Dirección del comercio ${i + 1}`}
                      className="mono"
                      placeholder="addr_test1…"
                      value={row.address}
                      onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, address: e.target.value } : r)))}
                    />
                    <button className="btn btn-small" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                      Quitar
                    </button>
                    {rowErrors[i] && <span className="cw-help cw-error cw-merchant-error">{rowErrors[i]}</span>}
                  </div>
                ))}
                {rows.length < 10 && (
                  <button className="btn btn-small" onClick={() => setRows([...rows, { name: "", address: "" }])}>
                    Agregar comercio
                  </button>
                )}
              </fieldset>

              <div className="cw-actions">
                <button className="btn" onClick={() => setStep(1)}>
                  Volver
                </button>
                <button className="btn btn-primary" onClick={() => setStep(3)} disabled={!rulesOk || !command}>
                  Ver el comando
                </button>
              </div>
            </>
          )}

          {step === 3 && command && (
            <>
              <h2>Corré este comando</h2>
              <p>Pegalo en una terminal de tu computadora.</p>
              <div className="cw-command">
                <code className="mono">{command}</code>
                <button className="btn btn-small btn-primary" onClick={copy}>
                  {copied ? "Copiado" : "Copiar"}
                </button>
              </div>
              <p className="cw-help">
                ¿No tenés Node? Instalalo desde{" "}
                <a href="https://nodejs.org" target="_blank" rel="noreferrer">
                  nodejs.org
                </a>{" "}
                (versión 22 o más nueva).
              </p>
              <ol className="cw-list">
                <li>
                  Crea una llave de pago y te dice cuántos tADA mandarle: unos 450. Casi todo queda guardado en los scripts
                  de la wallet. Los tADA son gratis en el{" "}
                  <a href={FAUCET_URL} target="_blank" rel="noreferrer">
                    faucet de preprod
                  </a>
                  .
                </li>
                <li>Cuando llegan, crea la wallet con tus reglas: son unas 17 transacciones, de 5 a 15 minutos.</li>
                <li>
                  {agentAddress
                    ? "Devuelve a tu Lace lo que sobra y borra la llave de pago. Tu Lace queda como la única dueña."
                    : "Deja al servidor MCP pagando desde la wallet nueva, devuelve a tu Lace lo que sobra y borra la llave de pago. Tu Lace queda como la única dueña."}
                </li>
              </ol>
              {agentAddress && (
                <p className="cw-help">
                  La llave del agente se creó en este navegador y se queda acá. El comando lleva solo su dirección pública.
                </p>
              )}
              <div className="cw-actions">
                <button className="btn" onClick={() => setStep(2)}>
                  Volver
                </button>
                <button className="btn btn-primary" onClick={() => setStep(4)}>
                  Ya lo corrí
                </button>
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <h2>{found ? "Tu wallet está lista" : "Esperando tu wallet"}</h2>
              {found ? (
                <>
                  <p aria-live="polite">
                    La encontramos en la red: <span className="mono">{shortAddress(found)}</span>. Podés hablar con tu agente
                    de dos formas:
                  </p>
                  <ul className="cw-list">
                    <li>
                      <strong>En esta página.</strong>{" "}
                      {boundHere
                        ? "El chat ya tiene la llave del agente: abrí la wallet y pedile un pago."
                        : "Abrí la wallet y cargá el archivo agent.key que dejó el comando."}
                    </li>
                    <li>
                      <strong>En Claude Desktop.</strong>{" "}
                      {boundHere
                        ? "Exportá la llave en Ajustes > Cuenta y seguí los pasos que muestra la wallet."
                        : "En la computadora donde corriste el comando, seguí los pasos que muestra la wallet."}
                    </li>
                  </ul>
                </>
              ) : (
                <>
                  <p aria-live="polite">
                    Dejá esta página abierta: cuando el comando termine, la wallet aparece acá y la abrimos. Revisamos cada
                    10 segundos{checks > 0 ? ` (van ${checks} intentos)` : ""}.
                  </p>
                  <p className="cw-help">
                    Antes de abrirla comprobamos en la cadena que la wallet existe y que tu Lace es dueña.
                  </p>
                </>
              )}
              <div className="cw-actions">
                {found ? (
                  <a className="btn btn-primary" href={`/w/${found}`}>
                    Abrir mi wallet
                  </a>
                ) : (
                  <button className="btn" onClick={() => setStep(3)}>
                    Ver el comando
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
