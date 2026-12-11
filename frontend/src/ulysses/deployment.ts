import { z } from "zod";
import type { UlyssesDeployment, Rule } from "ulysses-off-chain";

// Mirrors off-chain/src/node.ts's DeploymentRecord — the shape
// `scripts/deploy-preprod.ts` writes to deployments/preprod.json. This is
// the one boundary where untrusted/partial JSON enters the app, so we
// validate it rather than start with half-parsed data (golden rule: a
// contract artifact may be absent or stale).
const refSchema = z.object({ txHash: z.string(), outputIndex: z.number() });

const protocolDeploymentSchema = z.object({
  seed: refSchema,
  authKeyHash: z.string(),
  applyDelayMs: z.number(),
  fee: z.object({
    bps: z.number(),
    minLovelace: z.number(),
    address: z.string(),
  }),
});

const ruleSchema: z.ZodType<Rule> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cap"), ada: z.number().positive() }),
  z.object({ kind: z.literal("merchants"), merchants: z.array(z.string()), slot: z.number().int().optional() }),
  z.object({ kind: z.literal("bigPayment"), thresholdAda: z.number().positive() }),
  z.object({ kind: z.literal("paymentCap"), ada: z.number().positive() }),
  z.object({
    kind: z.literal("merchantCaps"),
    caps: z.array(z.object({ merchant: z.string(), ada: z.number().positive() })),
    slot: z.number().int().optional(),
  }),
  z.object({
    kind: z.literal("hours"),
    fromHour: z.number().int().min(0).max(23),
    toHour: z.number().int().min(0).max(23),
  }),
  z.object({ kind: z.literal("payCount"), max: z.number().int().positive() }),
  z.object({ kind: z.literal("expiry"), untilMs: z.number().int().positive(), slot: z.number().int().optional() }),
  z.object({ kind: z.literal("fee") }),
]).refine((r) => r.kind !== "hours" || r.fromHour !== r.toHour, "una franja no puede empezar y terminar a la misma hora");

// The contract refuses an empty window (from == to), and building the menu throws on one.
const hoursWindowSchema = z
  .object({
    fromHour: z.number().int().min(0).max(23),
    toHour: z.number().int().min(0).max(23),
  })
  .refine((w) => w.fromHour !== w.toHour, "una franja no puede empezar y terminar a la misma hora");

const ulyssesDeploymentSchema: z.ZodType<UlyssesDeployment> = z.object({
  owners: z.array(z.string()).min(1),
  ownerThreshold: z.number().int().min(1),
  agentKeyHash: z.string(),
  recoveryAddress: z.string(),
  capMenuAda: z.array(z.number().positive()).min(1),
  bigPaymentMenuAda: z.array(z.number().positive()).optional(),
  paymentCapMenuAda: z.array(z.number().positive()).optional(),
  hoursMenu: z.array(hoursWindowSchema).optional(),
  paymentCountMenu: z.array(z.number().int().positive()).optional(),
  intervalMs: z.number().positive(),
  applyDelayMs: z.number().min(0),
  protocol: protocolDeploymentSchema.optional(),
  networkId: z.union([z.literal(0), z.literal(1)]),
  settingsSeed: refSchema,
  limitsSeed: refSchema,
  walletSeed: refSchema,
});

const deploymentRecordSchema = z.object({
  network: z.literal("preprod"),
  deployedAt: z.string().optional(),
  deployment: ulyssesDeploymentSchema,
  rules: z.array(ruleSchema),
  merchants: z.record(z.string(), z.string()),
  roles: z.record(z.string(), z.string().nullable()),
  scripts: z.record(z.string(), z.unknown()),
});

export interface DeploymentRecord {
  network: "preprod";
  deployedAt?: string;
  deployment: UlyssesDeployment;
  rules: Rule[];
  merchants: Record<string, string>;
  roles: Record<string, string | null>;
  scripts: Record<string, unknown>;
}

/** A record from elsewhere (the wallet registry), checked against the same schema. Null if it does not fit. */
export function parseDeploymentRecord(json: unknown): DeploymentRecord | null {
  const parsed = deploymentRecordSchema.safeParse(json);
  return parsed.success ? (parsed.data as DeploymentRecord) : null;
}

export type DeploymentLoadResult =
  | { status: "ok"; record: DeploymentRecord }
  | { status: "missing" }
  | { status: "invalid"; error: string };

// Fetched as a static asset at /deployments/preprod.json — the Justfile's
// `frontend` target copies it in from the repo-root deployments/ directory
// (Juan's deploy output) when present. Absence is a normal state (no deploy
// yet), not an error: the UI shows "sin wallet de demo" rather than crashing.
export async function loadDemoDeployment(): Promise<DeploymentLoadResult> {
  let res: Response;
  try {
    res = await fetch("/deployments/preprod.json");
  } catch {
    return { status: "missing" };
  }
  if (!res.ok) return { status: "missing" };

  // A dev server's SPA fallback (or a static host's own) answers an unknown
  // path with index.html and status 200, so an HTML response here means
  // "no file", not "an invalid one".
  if (!(res.headers.get("content-type") ?? "").includes("json")) {
    return { status: "missing" };
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return { status: "invalid", error: "deployments/preprod.json no es JSON válido." };
  }

  const parsed = deploymentRecordSchema.safeParse(json);
  if (!parsed.success) {
    return { status: "invalid", error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  }
  return { status: "ok", record: parsed.data as DeploymentRecord };
}
