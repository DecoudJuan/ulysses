/**
 * The `ulysses-wallet create` command the /crear wizard hands the owner. The
 * flags and their menus mirror off-chain/src/create.ts, which checks them again.
 */

/** The first ulysses-wallet release with `create --agent` (published by the lead after review). */
export const CLI_VERSION = "0.5.2";

export const CAP_OPTIONS = [5, 10, 20, 40, 80];
export const APPROVAL_OPTIONS = [5, 10, 20, 50];
export const MAX_DEPOSIT_ADA = 1_000;
export const MERCHANT_NAME = /^[a-z0-9][a-z0-9-]{0,31}$/i;

export interface CreateRules {
  capAda: number;
  /** null: the agent never needs the owner's signature. */
  approvalAda: number | null;
  depositAda: number;
  merchants: { name: string; address: string }[];
}

export const DEFAULT_RULES: CreateRules = { capAda: 20, approvalAda: 10, depositAda: 20, merchants: [] };

/** One line, the same in bash, zsh, PowerShell and cmd: only the merchant list is quoted. */
export function buildCreateCommand(owner: string, rules: CreateRules, version = CLI_VERSION, agent?: string): string {
  // Everything pasted into a shell is checked to be plain bech32 or a plain name first.
  const address = /^addr_test1[02-9ac-hj-np-z]{20,200}$/;
  if (!address.test(owner)) throw new Error("owner is not a preprod address");
  // The agent key made in this browser: only its public address goes in the command.
  if (agent !== undefined && (!address.test(agent) || agent === owner)) throw new Error("agent is not a preprod address");
  for (const m of rules.merchants) {
    if (!MERCHANT_NAME.test(m.name.trim()) || !address.test(m.address.trim())) throw new Error("invalid merchant");
  }
  if (!CAP_OPTIONS.includes(rules.capAda)) throw new Error("cap off the menu");
  if (rules.approvalAda !== null && !APPROVAL_OPTIONS.includes(rules.approvalAda)) throw new Error("approval off the menu");
  if (!Number.isInteger(rules.depositAda) || rules.depositAda < 0 || rules.depositAda > MAX_DEPOSIT_ADA) {
    throw new Error("deposit out of range");
  }
  const parts = [
    "npx",
    "-y",
    `ulysses-wallet@${version}`,
    "create",
    "--owner",
    owner,
    "--cap",
    String(rules.capAda),
    "--approval",
    rules.approvalAda === null ? "off" : String(rules.approvalAda),
    "--deposit",
    String(rules.depositAda),
  ];
  if (rules.merchants.length) {
    parts.push("--merchants", `"${rules.merchants.map((m) => `${m.name.trim()}=${m.address.trim()}`).join(",")}"`);
  }
  if (agent !== undefined) parts.push("--agent", agent);
  return parts.join(" ");
}
