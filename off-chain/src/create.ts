/**
 * `ulysses-wallet create`: a Ulysses wallet of your own, owned by your Lace.
 *
 *   npx -y ulysses-wallet create --owner <addr_test1...> [--cap 20] [--approval 10]
 *                                [--merchants name=addr_test1...,name=...] [--deposit 20]
 *                                [--agent <addr_test1... | key hash>]
 *
 * `--agent` takes an agent key made elsewhere (the web wizard makes it in the
 * browser and passes only its public address): then no agent.key is written.
 *
 * 1. A one-time payer key (~/.ulysses/payer.key, mode 600) receives tADA from
 *    the preprod faucet. The command says how much and waits.
 * 2. It deploys the wallet with that key: owners are the payer key and the
 *    Lace address, one signature enough. The payer key is an owner only so it
 *    can sign the creation.
 * 3. It writes the deployment record to ~/.ulysses/wallets/<wallet>.json, makes
 *    the agent key and the MCP config point at it, sends what is left to the
 *    Lace address (a few tADA to the agent for fees) and deletes the payer key.
 *    From then on the Lace is the only owner anyone holds a key for.
 * 4. It registers the record (public data) with the services Worker, so the
 *    web app finds the wallet when that Lace connects.
 *
 * No secret is ever printed.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { type BuiltTx, MeshWallet, output, TxBuilder } from "@meshsdk/core";
import { bech32 } from "bech32";

import {
  bundledRecord,
  DEFAULT_CONFIG,
  DEFAULT_KEY_FILE,
  ensureConfig,
  initConfig,
  readAgentKeyFile,
  readKeyFile,
  ULYSSES_HOME,
  type UlyssesConfigFile,
  useDeployment,
} from "./config.js";
import {
  createProvider,
  type DeploymentRecord,
  loadEnv,
  recordScripts,
  resolveNetwork,
  waitForTx,
  walletFromMnemonic,
} from "./node.js";
import { deployUlysses, referenceScriptList } from "./ulysses/deploy.js";
import { LOVELACE_PER_BYTE } from "./ulysses/refs.js";
import {
  assignSlots,
  DAY_MS,
  DEFAULT_BIG_PAYMENT_MENU_ADA,
  type Rule,
  scriptHash,
  type UlyssesConfig,
  type UlyssesDeployment,
  ulyssesScripts,
} from "./ulysses/scripts.js";

export const CAP_MENU_ADA = [5, 10, 20, 40, 80];
export const APPROVAL_MENU_ADA = DEFAULT_BIG_PAYMENT_MENU_ADA;
export const FAUCET_URL = "https://docs.cardano.org/cardano-testnets/tools/faucet";
export const PAYER_KEY_FILE = join(ULYSSES_HOME, "payer.key");
export const WALLETS_DIR = join(ULYSSES_HOME, "wallets");
const MAX_MERCHANTS = 10;
const MAX_DEPOSIT_ADA = 1_000;
/** tADA the agent key gets for fees when it has less than half of it. */
const AGENT_FLOAT = 5_000_000n;
const POLL_MS = 10_000;

export interface CreateOptions {
  /** The Lace address that owns the wallet (also where closing sends the funds). */
  owner: string;
  ownerKeyHash: string;
  capAda: number;
  /** Payments above this need the owner's signature; null: none. */
  approvalAda: number | null;
  merchants: Record<string, string>;
  depositAda: number;
  /**
   * `--agent`: an agent key made elsewhere (the /crear wizard makes it in the
   * browser). Only its public part comes here: the payment key hash, and the
   * address that gets the fee float. Null: the CLI makes ~/.ulysses/agent.key.
   */
  agent: { keyHash: string; address: string } | null;
}

export class CreateArgsError extends Error {}

const hex = (bytes: number[] | Uint8Array) => Buffer.from(bytes).toString("hex");

/**
 * A preprod (testnet) Shelley address: its header type and payment credential.
 * Null if it is not one.
 */
export function parseTestnetAddress(address: string): { type: number; paymentHash: string } | null {
  try {
    if (address.length > 200) return null;
    const { prefix, words } = bech32.decode(address, 200);
    if (prefix !== "addr_test") return null;
    const bytes = bech32.fromWords(words);
    const header = bytes[0]!;
    if ((header & 0x0f) !== 0) return null;
    const type = header >> 4;
    if (type > 7 || bytes.length < 29) return null;
    return { type, paymentHash: hex(bytes.slice(1, 29)) };
  } catch {
    return null;
  }
}

/** The preprod enterprise address (payment key only, no stake part) of a payment key hash. */
export function enterpriseAddressOf(keyHash: string): string {
  const bytes = [0x60, ...Buffer.from(keyHash, "hex")];
  return bech32.encode("addr_test", bech32.toWords(bytes), 200);
}

/**
 * `--agent`: the agent's preprod key address (what the wizard passes; the float
 * goes there, where a wallet made from the phrase finds it) or a bare 56-hex
 * payment key hash (the float goes to its enterprise address). Null if neither.
 */
export function parseAgentArg(value: string): { keyHash: string; address: string } | null {
  if (/^[0-9a-f]{56}$/i.test(value)) return { keyHash: value.toLowerCase(), address: enterpriseAddressOf(value.toLowerCase()) };
  const keyHash = ownerKeyHashOf(value);
  return keyHash ? { keyHash, address: value } : null;
}

/** The payment key hash of a preprod address with a key (not a script) as its payment part. */
export function ownerKeyHashOf(address: string): string | null {
  const parsed = parseTestnetAddress(address);
  // Types 0, 2, 4 and 6 have a key hash as the payment credential.
  return parsed && parsed.type % 2 === 0 ? parsed.paymentHash : null;
}

const bad = (es: string, en: string) => new CreateArgsError(`${es}\n${en}`);

function wholeAda(flag: string, value: string): number {
  if (!/^\d+$/.test(value)) throw bad(`${flag} lleva un número entero de tADA.`, `${flag} takes a whole number of tADA.`);
  return Number(value);
}

/** The flags of `create`, checked. Throws CreateArgsError with a message for the user. */
export function parseCreateArgs(argv: string[]): CreateOptions {
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) throw bad(`No entiendo "${arg}".`, `Unexpected argument "${arg}".`);
    const eq = arg.indexOf("=");
    const name = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
    const value = eq > 0 ? arg.slice(eq + 1) : argv[++i];
    if (!["owner", "cap", "approval", "merchants", "deposit", "agent"].includes(name)) {
      throw bad(`Opción desconocida: --${name}.`, `Unknown option: --${name}.`);
    }
    if (value === undefined || value.startsWith("--")) throw bad(`Falta el valor de --${name}.`, `--${name} needs a value.`);
    if (flags.has(name)) throw bad(`--${name} aparece dos veces.`, `--${name} is given twice.`);
    flags.set(name, value.trim());
  }

  const owner = flags.get("owner") ?? "";
  if (!owner) {
    throw bad(
      "Falta --owner: la dirección de tu Lace en preprod (addr_test1...).",
      "Missing --owner: your Lace address on preprod (addr_test1...).",
    );
  }
  const ownerKeyHash = ownerKeyHashOf(owner);
  if (!ownerKeyHash) {
    throw bad(
      "--owner no es una dirección de preprod con llave (addr_test1...). Copiala de Lace, con la red en Preprod.",
      "--owner is not a preprod key address (addr_test1...). Copy it from Lace, with the network set to Preprod.",
    );
  }

  const capAda = wholeAda("--cap", flags.get("cap") ?? "20");
  if (!CAP_MENU_ADA.includes(capAda)) {
    throw bad(`--cap tiene que ser uno de ${CAP_MENU_ADA.join(", ")}.`, `--cap must be one of ${CAP_MENU_ADA.join(", ")}.`);
  }

  const approvalRaw = flags.get("approval") ?? "10";
  const approvalAda = ["off", "no", "0"].includes(approvalRaw) ? null : wholeAda("--approval", approvalRaw);
  if (approvalAda !== null && !APPROVAL_MENU_ADA.includes(approvalAda)) {
    throw bad(
      `--approval tiene que ser uno de ${APPROVAL_MENU_ADA.join(", ")}, u off.`,
      `--approval must be one of ${APPROVAL_MENU_ADA.join(", ")}, or off.`,
    );
  }

  const depositAda = wholeAda("--deposit", flags.get("deposit") ?? "20");
  if (depositAda > MAX_DEPOSIT_ADA) {
    throw bad(`--deposit puede ser hasta ${MAX_DEPOSIT_ADA}.`, `--deposit can be at most ${MAX_DEPOSIT_ADA}.`);
  }

  const merchants: Record<string, string> = {};
  const list = flags.get("merchants") ?? "";
  for (const entry of list ? list.split(",") : []) {
    const eq = entry.indexOf("=");
    const name = entry.slice(0, eq).trim();
    const address = entry.slice(eq + 1).trim();
    if (eq < 1 || !/^[a-z0-9][a-z0-9-]{0,31}$/i.test(name)) {
      throw bad(
        `En --merchants, "${entry.slice(0, 40)}" no es nombre=dirección (nombre: letras, números y guiones).`,
        `In --merchants, "${entry.slice(0, 40)}" is not name=address (name: letters, digits and dashes).`,
      );
    }
    if (!parseTestnetAddress(address)) {
      throw bad(`La dirección de ${name} no es de preprod (addr_test1...).`, `The address of ${name} is not a preprod address (addr_test1...).`);
    }
    if (name in merchants) throw bad(`${name} aparece dos veces.`, `${name} is listed twice.`);
    if (Object.values(merchants).includes(address)) {
      throw bad(`La dirección de ${name} ya está en la lista.`, `The address of ${name} is listed already.`);
    }
    merchants[name] = address;
  }
  if (Object.keys(merchants).length > MAX_MERCHANTS) {
    throw bad(`Hasta ${MAX_MERCHANTS} comercios.`, `At most ${MAX_MERCHANTS} merchants.`);
  }

  const agentRaw = flags.get("agent");
  const agent = agentRaw === undefined ? null : parseAgentArg(agentRaw);
  if (agentRaw !== undefined && !agent) {
    throw bad(
      "--agent lleva la dirección de preprod del agente (addr_test1...) o su key hash (56 caracteres hexadecimales).",
      "--agent takes the agent's preprod address (addr_test1...) or its key hash (56 hex characters).",
    );
  }
  if (agent && agent.keyHash === ownerKeyHash) {
    throw bad("--agent es la misma llave que --owner: el agente necesita una llave propia.", "--agent is the same key as --owner: the agent needs its own key.");
  }

  return { owner, ownerKeyHash, capAda, approvalAda, merchants, depositAda, agent };
}

/** The wallet's first rules, from the options. */
export function initialRules(opts: CreateOptions, withFee: boolean): Rule[] {
  const addresses = Object.values(opts.merchants);
  return [
    { kind: "cap", ada: opts.capAda },
    ...(addresses.length ? [{ kind: "merchants" as const, merchants: addresses }] : []),
    ...(opts.approvalAda !== null ? [{ kind: "bigPayment" as const, thresholdAda: opts.approvalAda }] : []),
    ...(withFee ? [{ kind: "fee" as const }] : []),
  ];
}

/**
 * Lovelace the payer needs, with margin: the reference scripts (most of it),
 * the outputs the creation locks, the stake deposits of the script
 * credentials, the starting budget, the agent's fee float and the fees.
 */
export function fundingNeeded(config: UlyssesConfig, rules: Rule[], depositAda: number, networkId: 0 | 1 = 0) {
  const seed = { txHash: "00".repeat(32), outputIndex: 0 };
  const template: UlyssesDeployment = { ...config, networkId, settingsSeed: seed, limitsSeed: seed, walletSeed: seed };
  const s = ulyssesScripts(template);
  const slotted = assignSlots([], rules);
  const unique = new Map(referenceScriptList(s, slotted).map((script) => [scriptHash(script), script]));
  let refs = 0n;
  for (const script of unique.values()) refs += BigInt(Math.ceil((script.code.length / 2 + 1_000) * LOVELACE_PER_BYTE));
  const ada = (n: number) => BigInt(n) * 1_000_000n;
  // Settings 3, limits 8, wallet output 5; 2 per registered script credential (admin, deposit, each rule).
  const locked = ada(3 + 8 + 5) + ada(2) * BigInt(slotted.length + 2);
  const total = refs + locked + ada(depositAda) + AGENT_FLOAT + ada(25);
  // Rounded up to whole tADA.
  const lovelace = ((total + 999_999n) / 1_000_000n) * 1_000_000n;
  return { lovelace, referenceScripts: refs, transactions: 4 + Math.ceil(unique.size / 2) + (depositAda > 0 ? 1 : 0) };
}

const tada = (lovelace: bigint) => `${(Number(lovelace) / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 2 })} tADA`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function brew(): string[] {
  const brewed = MeshWallet.brew();
  return Array.isArray(brewed) ? brewed : String(brewed).split(" ");
}

/** The payer key: created on the first run, kept until a wallet is created with it. */
function payerWords(): { words: string[]; created: boolean } {
  mkdirSync(ULYSSES_HOME, { recursive: true, mode: 0o700 });
  if (existsSync(PAYER_KEY_FILE)) return { words: readKeyFile(PAYER_KEY_FILE), created: false };
  const words = brew();
  writeFileSync(PAYER_KEY_FILE, words.join(" ") + "\n", { mode: 0o600 });
  chmodSync(PAYER_KEY_FILE, 0o600);
  return { words, created: true };
}

/** POST the record to the services Worker; true when stored. */
async function register(servicesUrl: string, record: unknown): Promise<{ ok: boolean; detail: string }> {
  let detail = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${servicesUrl.replace(/\/+$/, "")}/registry`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(record),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) return { ok: true, detail: "" };
      const body = (await res.json().catch(() => ({}))) as { error?: unknown };
      detail = `${res.status} ${String(body.error ?? "").slice(0, 200)}`;
      // A refusal will not change on a retry; a rate limit or a server error may.
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      detail = err instanceof Error ? err.message : String(err);
    }
    await wait(5_000 * attempt);
  }
  return { ok: false, detail };
}

export async function runCreate(argv: string[]): Promise<void> {
  const opts = parseCreateArgs(argv);
  // The environment only (DEMETER_API_KEY, KOIOS_API_KEY, BLOCKFROST_PROJECT_ID,
  // or INDEXER_URL for a local devnet): no .env file of the current folder.
  const env = loadEnv([]);
  const devnet = env.provider.kind === "yaci";
  if (!devnet && env.network !== "preprod") {
    throw new Error("create works on preprod only (CARDANO_NETWORK=preprod) / create funciona solo en preprod.");
  }
  const provider = createProvider(env.provider);
  const network = await resolveNetwork(env, provider);
  const demo = bundledRecord("preprod");
  // A wallet always starts with a merchant list (§2): with none given, the demo's
  // paid services, so the agent can never pay an arbitrary address.
  if (!Object.keys(opts.merchants).length) opts.merchants = { ...demo.merchants };
  // The protocol fee settings of the demo, shared by every wallet on preprod. A
  // devnet has none.
  const protocol = devnet ? undefined : demo.deployment.protocol;

  const payerKey = payerWords();
  const payer = await walletFromMnemonic(payerKey.words, provider, env.networkId);

  // The agent key and the MCP config: the ones `init` makes, created if missing.
  // With --agent the key lives where it was made (the browser): only the config.
  let agent: { keyHash: string; address: string };
  if (opts.agent) {
    ensureConfig();
    agent = opts.agent;
  } else {
    initConfig(brew());
    const cfg = JSON.parse(readFileSync(DEFAULT_CONFIG, "utf8")) as UlyssesConfigFile;
    agent = await walletFromMnemonic(readAgentKeyFile(cfg.agentKeyFile ?? DEFAULT_KEY_FILE), provider, env.networkId);
  }
  if (agent.keyHash === opts.ownerKeyHash) {
    throw new Error("--owner is the agent's own key / --owner es la llave del agente: usá la dirección de tu Lace.");
  }

  const rules = initialRules(opts, protocol !== undefined);
  const config: UlyssesConfig = {
    // The payer key signs the creation; then it is deleted, and the Lace stays.
    owners: [payer.keyHash, opts.ownerKeyHash],
    ownerThreshold: 1,
    agentKeyHash: agent.keyHash,
    recoveryAddress: opts.owner,
    capMenuAda: CAP_MENU_ADA,
    intervalMs: DAY_MS,
    applyDelayMs: 60_000,
    ...(protocol ? { protocol } : {}),
  };
  const need = fundingNeeded(config, rules, opts.depositAda, env.networkId);

  console.log("Ulysses: crear tu wallet / create your wallet");
  console.log(`  Dueño / owner (Lace):   ${opts.owner}`);
  console.log(`  Agente / agent:         ${agent.address}`);
  console.log(
    `  Reglas / rules:         tope ${opts.capAda} tADA por día` +
      (opts.approvalAda !== null ? `, tu firma arriba de ${opts.approvalAda} tADA` : "") +
      (Object.keys(opts.merchants).length ? `, comercios: ${Object.keys(opts.merchants).join(", ")}` : ", sin lista de comercios"),
  );
  console.log("");

  const balanceOf = async (address: string) =>
    (await provider.fetchAddressUTxOs(address))
      .flatMap((u) => u.output.amount)
      .filter((a) => a.unit === "lovelace")
      .reduce((sum, a) => sum + BigInt(a.quantity), 0n);

  let have = await balanceOf(payer.address).catch(() => 0n);
  if (have < need.lovelace) {
    console.log(payerKey.created ? `Llave de pago creada / payer key created: ${PAYER_KEY_FILE}` : `Llave de pago / payer key: ${PAYER_KEY_FILE}`);
    console.log("");
    console.log(`Mandale ${tada(need.lovelace)} a esta dirección / Send ${tada(need.lovelace)} to this address:`);
    console.log("");
    console.log(`  ${payer.address}`);
    console.log("");
    console.log(`Pedí tADA en el faucet de preprod / get tADA from the preprod faucet: ${FAUCET_URL}`);
    console.log(
      `Casi todo (${tada(need.referenceScripts)}) queda en los scripts de referencia de la wallet; lo que sobre vuelve a tu Lace.`,
    );
    console.log(`Most of it (${tada(need.referenceScripts)}) stays in the wallet's reference scripts; what is left goes back to your Lace.`);
    console.log("Si cortás el comando, volvé a correrlo: usa la misma llave. / If you stop, run it again: it reuses the same key.");
    console.log("");
    let shown = have;
    while (have < need.lovelace) {
      await wait(POLL_MS);
      have = await balanceOf(payer.address).catch(() => have);
      if (have !== shown) {
        console.log(`  Llegaron / received ${tada(have)} de / of ${tada(need.lovelace)}`);
        shown = have;
      }
    }
  }
  console.log(`Fondos listos / funded: ${tada(have)}.`);
  console.log(`Creando la wallet: unas ${need.transactions} transacciones, de 5 a 15 minutos.`);
  console.log(`Creating the wallet: about ${need.transactions} transactions, 5 to 15 minutes.`);

  let sent = 0;
  const send = async (built: BuiltTx) => {
    await built.sign();
    await built.submit();
    sent += 1;
    console.log(`  [${sent}] tx enviada / sent ${built.txHash}`);
    await waitForTx(provider, built.txHash);
    return built.txHash;
  };

  let deployment: UlyssesDeployment;
  try {
    deployment = await deployUlysses({
      provider,
      network,
      networkId: env.networkId,
      owner: payer.wallet,
      config,
      rules,
      depositLovelace: BigInt(opts.depositAda) * 1_000_000n,
      send,
    });
  } catch (err) {
    console.error("");
    console.error("La creación se cortó. Lo que quedó sigue en la llave de pago; volvé a correr el comando.");
    console.error("Creation stopped. What is left stays in the payer key; run the command again.");
    throw err;
  }

  const scripts = recordScripts(deployment, rules);
  const walletAddress = String(scripts.walletAddress);
  const appUrl = ((process.env.ULYSSES_APP_URL ?? "").trim() || demo.app || "").replace(/\/+$/, "");
  const servicesUrl = ((process.env.ULYSSES_SERVICES_URL ?? "").trim() || demo.services?.url || "").replace(/\/+$/, "");
  // Paid (x402) services the agent may call: the demo's, for merchants that are them.
  const x402 = Object.fromEntries(
    Object.entries(demo.services?.x402 ?? {}).filter(([name]) => opts.merchants[name] && opts.merchants[name] === demo.merchants[name]),
  );
  const record: DeploymentRecord & { deployedAt: string } = {
    network: "preprod",
    deployedAt: new Date().toISOString(),
    deployment,
    rules: assignSlots([], rules),
    merchants: opts.merchants,
    ...(appUrl ? { app: appUrl } : {}),
    ...(servicesUrl ? { services: { url: servicesUrl, x402 } } : {}),
    roles: {
      ownerAddress: opts.owner,
      laceOwnerAddress: opts.owner,
      agentAddress: agent.address,
      recoveryAddress: opts.owner,
    },
    scripts,
  };
  mkdirSync(WALLETS_DIR, { recursive: true, mode: 0o700 });
  const recordFile = join(WALLETS_DIR, `${walletAddress}.json`);
  writeFileSync(recordFile, JSON.stringify(record, null, 2) + "\n");
  const before = useDeployment(recordFile);
  console.log("");
  console.log(`Wallet creada / created: ${walletAddress}`);
  console.log(`  Registro / record: ${recordFile}`);
  console.log(`  El servidor MCP (npx ulysses-wallet) ahora paga desde esta wallet / now pays from this wallet (${DEFAULT_CONFIG}).`);
  if (before) console.log(`  Antes apuntaba a / it pointed at: ${before}`);

  // What is left goes to the Lace; the agent gets a few tADA for fees. Then
  // the payer key goes: it is an owner of the wallet only to sign its creation.
  try {
    const float = (await balanceOf(agent.address)) < AGENT_FLOAT / 2n ? [output({ address: agent.address, value: { lovelace: AGENT_FLOAT } })] : [];
    await send(await new TxBuilder({ network, provider }).build(float, { payer: payer.wallet, sendAllTo: opts.owner }));
    unlinkSync(PAYER_KEY_FILE);
    console.log("  El resto volvió a tu Lace y la llave de pago se borró: la única dueña es tu Lace.");
    console.log("  The rest went back to your Lace and the payer key was deleted: your Lace is the only owner.");
  } catch (err) {
    console.error(`  No se pudo devolver el resto / could not return the rest: ${err instanceof Error ? err.message : err}`);
    console.error(`  La llave de pago sigue en ${PAYER_KEY_FILE}. Es co-dueña de la wallet: borrala cuando la vacíes.`);
    console.error(`  The payer key is still at ${PAYER_KEY_FILE}. It co-owns the wallet: delete it once it is empty.`);
  }

  if (servicesUrl && !devnet) {
    const reg = await register(servicesUrl, record);
    if (reg.ok) console.log("  Registrada para la web / registered for the web app.");
    else {
      console.error(`  No se pudo registrar en la web / could not register for the web app (${reg.detail}).`);
      console.error(`  La wallet existe igual; el registro está en ${recordFile}.`);
    }
  }
  console.log("");
  if (appUrl) {
    console.log("Abrila en la web y conectá tu Lace / open it in the web app and connect your Lace:");
    console.log(`  ${appUrl}/w/${walletAddress}`);
  }
  if (opts.agent) {
    console.log("La llave del agente vive en el navegador donde usaste el asistente: ahí el chat ya funciona.");
    console.log("The agent key lives in the browser that ran the wizard: the chat works there already.");
    console.log("Para usarlo desde Claude Desktop, exportala (Ajustes > Cuenta > Exportar la llave del agente) y guardala como:");
    console.log("To use it from Claude Desktop, export it (Ajustes > Cuenta > Exportar la llave del agente) and save it as:");
    console.log(`  ${DEFAULT_KEY_FILE}`);
    if (existsSync(DEFAULT_KEY_FILE)) {
      console.log("Ese archivo ya existe y es de otro agente: reemplazalo por la llave exportada para que el servidor MCP pague desde esta wallet.");
      console.log("That file exists and belongs to another agent: replace it with the exported key so the MCP server pays from this wallet.");
    }
    return;
  }
  console.log("Tu agente: reiniciá tu cliente MCP para que tome la wallet nueva / restart your MCP client to pick up the new wallet.");
}
