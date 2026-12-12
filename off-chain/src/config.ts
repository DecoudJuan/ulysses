/**
 * Where the MCP server and the CLI get their settings.
 *
 * Installed with npm, everything comes from one JSON file, `~/.ulysses/config.json`
 * (or `--config <path>`, or ULYSSES_CONFIG):
 *
 *   {
 *     "network": "preprod",
 *     "deployment": "/path/or/https-url/to/deployment.json",   // optional: the bundled demo wallet otherwise
 *     "deploymentSha256": "…",                                  // required when "deployment" is a URL
 *     "agentKeyFile": "~/.ulysses/agent.key",                     // the agent's recovery phrase, and nothing else
 *     "provider": { "blockfrostProjectId": "", "demeterApiKey": "", "koiosApiKey": "" },
 *     "onInjection": "freeze"                                   // or "lock": stop this session only
 *   }
 *
 * The file holds a PATH to the agent key, never the key. There is no place for
 * an owner key: owner actions are done in the Ulysses app with the owner's own
 * wallet. Inside the repository (no config file), the old way still works: the
 * network from ../.env, AGENT_MNEMONIC from off-chain/.env.local and the
 * deployment from ../deployments/.
 */
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  type DeploymentRecord,
  type UlyssesEnv,
  loadDeploymentRecord,
  loadEnv,
  type Network,
  withEndpointOverrides,
} from "./node.js";

export interface UlyssesConfigFile {
  network?: Network;
  deployment?: string;
  deploymentSha256?: string;
  agentKeyFile?: string;
  provider?: { blockfrostProjectId?: string; demeterApiKey?: string; koiosApiKey?: string };
  onInjection?: "freeze" | "lock";
}

export interface Runtime {
  env: UlyssesEnv;
  record: DeploymentRecord;
  agentWords: string[];
  onInjection: "freeze" | "lock";
  /** Where the settings came from, for the startup log (no secrets). */
  source: string;
}

export const ULYSSES_HOME = join(homedir(), ".ulysses");
export const DEFAULT_CONFIG = join(ULYSSES_HOME, "config.json");
export const DEFAULT_KEY_FILE = join(ULYSSES_HOME, "agent.key");

const here = dirname(fileURLToPath(import.meta.url));
const expand = (p: string) => (p.startsWith("~") ? join(homedir(), p.slice(1)) : resolve(p));

/** The demo wallet's record shipped inside the package (see mcp/). */
export function bundledRecord(network: Network): DeploymentRecord {
  for (const path of [join(here, "deployments", `${network}.json`), join(here, "..", "..", "deployments", `${network}.json`)]) {
    if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8")) as DeploymentRecord;
  }
  throw new Error(`No deployment record for ${network}. Set "deployment" in the config file.`);
}

async function loadRecord(cfg: UlyssesConfigFile, network: Network): Promise<DeploymentRecord> {
  if (!cfg.deployment) return bundledRecord(network);
  if (/^https?:\/\//.test(cfg.deployment)) {
    // The record says which address each merchant name means: a URL is only
    // trusted pinned to the hash of its content.
    if (!cfg.deploymentSha256) throw new Error('A deployment URL needs "deploymentSha256" in the config file.');
    if (!cfg.deployment.startsWith("https://")) throw new Error("The deployment URL must be https.");
    const res = await fetch(cfg.deployment, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Could not fetch the deployment record (${res.status}).`);
    const text = await res.text();
    const hash = createHash("sha256").update(text).digest("hex");
    if (hash !== cfg.deploymentSha256.toLowerCase()) {
      throw new Error(`The deployment record does not match deploymentSha256 (got ${hash}).`);
    }
    return JSON.parse(text) as DeploymentRecord;
  }
  return JSON.parse(readFileSync(expand(cfg.deployment), "utf8")) as DeploymentRecord;
}

/** The agent's recovery phrase from its file. Refuses a file other users can read. */
export function readAgentKeyFile(path: string): string[] {
  const file = expand(path);
  if (!existsSync(file)) throw new Error(`No agent key at ${file}. Create one with the init command.`);
  return readKeyFile(file);
}

/** A recovery phrase from a key file. Refuses a file other users can read. */
export function readKeyFile(file: string): string[] {
  if (process.platform !== "win32" && (statSync(file).mode & 0o077) !== 0) {
    throw new Error(`${file} is readable by other users. Run: chmod 600 ${file}`);
  }
  const words = readFileSync(file, "utf8").trim().split(/\s+/);
  if (words.length < 12) throw new Error(`${file} does not hold a recovery phrase.`);
  return words;
}

export function configPath(argv: string[]): string | null {
  const flag = argv.indexOf("--config");
  const explicit = flag >= 0 ? argv[flag + 1] : process.env.ULYSSES_CONFIG;
  if (explicit) return expand(explicit);
  return existsSync(DEFAULT_CONFIG) ? DEFAULT_CONFIG : null;
}

export async function loadRuntime(argv: string[] = process.argv.slice(2)): Promise<Runtime> {
  const path = configPath(argv);
  if (!path) {
    // Inside the repository: paths in node.ts are relative to off-chain/.
    const offChain = resolve(here, "..");
    if (existsSync(join(offChain, "..", "deployments"))) process.chdir(offChain);
    const env = loadEnv();
    const words = (process.env.AGENT_MNEMONIC ?? "").trim().split(/\s+/);
    if (words.length < 12) {
      throw new Error("No config file. Create one with the `init` command, or set AGENT_MNEMONIC in off-chain/.env.local.");
    }
    return { env, record: withEndpointOverrides(loadDeploymentRecord(env.network)), agentWords: words, onInjection: "freeze", source: "repository .env" };
  }
  if (!existsSync(path)) throw new Error(`No config file at ${path}.`);
  const cfg = JSON.parse(readFileSync(path, "utf8")) as UlyssesConfigFile;
  const network = cfg.network ?? "preprod";
  if (!["preview", "preprod", "mainnet"].includes(network)) throw new Error("network must be preview, preprod or mainnet");
  const p = cfg.provider ?? {};
  const env: UlyssesEnv = {
    network,
    networkId: network === "mainnet" ? 1 : 0,
    provider: p.blockfrostProjectId
      ? { kind: "blockfrost-project", projectId: p.blockfrostProjectId }
      : p.demeterApiKey
        ? { kind: "blockfrost", url: `https://${p.demeterApiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0` }
        : { kind: "koios", network, token: p.koiosApiKey || undefined },
  };
  return {
    env,
    record: withEndpointOverrides(await loadRecord(cfg, network)),
    agentWords: readAgentKeyFile(cfg.agentKeyFile ?? DEFAULT_KEY_FILE),
    onInjection: cfg.onInjection === "lock" ? "lock" : "freeze",
    source: path,
  };
}

/** `init`: write a config file and an agent key file, never overwriting either. */
export function initConfig(words: string[], network: Network = "preprod"): { config: string; keyFile: string; created: boolean } {
  mkdirSync(ULYSSES_HOME, { recursive: true, mode: 0o700 });
  const created = !existsSync(DEFAULT_KEY_FILE);
  if (created) {
    writeFileSync(DEFAULT_KEY_FILE, words.join(" ") + "\n", { mode: 0o600 });
    chmodSync(DEFAULT_KEY_FILE, 0o600);
  }
  if (!existsSync(DEFAULT_CONFIG)) {
    const cfg: UlyssesConfigFile = { network, agentKeyFile: DEFAULT_KEY_FILE, provider: {}, onInjection: "freeze" };
    writeFileSync(DEFAULT_CONFIG, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  }
  return { config: DEFAULT_CONFIG, keyFile: DEFAULT_KEY_FILE, created };
}

/** The config file alone, without making an agent key (`create --agent`). Never overwrites. */
export function ensureConfig(network: Network = "preprod"): string {
  mkdirSync(ULYSSES_HOME, { recursive: true, mode: 0o700 });
  if (!existsSync(DEFAULT_CONFIG)) {
    const cfg: UlyssesConfigFile = { network, agentKeyFile: DEFAULT_KEY_FILE, provider: {}, onInjection: "freeze" };
    writeFileSync(DEFAULT_CONFIG, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  }
  return DEFAULT_CONFIG;
}

/**
 * Point the config file at a wallet's deployment record (`create`). Returns the
 * deployment it pointed at before, if another one.
 */
export function useDeployment(recordPath: string, config = DEFAULT_CONFIG): string | null {
  const cfg = JSON.parse(readFileSync(config, "utf8")) as UlyssesConfigFile;
  const before = cfg.deployment && cfg.deployment !== recordPath ? cfg.deployment : null;
  cfg.deployment = recordPath;
  delete cfg.deploymentSha256;
  writeFileSync(config, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  return before;
}
