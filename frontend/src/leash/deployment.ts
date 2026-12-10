import { z } from "zod";
import type { LeashDeployment } from "./types";

// Mirrors LeashDeployment in ./types. Kept separate because this is the one
// boundary where untrusted/partial JSON enters the app (golden rule: a
// contract artifact may be absent or stale, and we must not start with
// half-parsed data).
const hashHex = (len: number) => z.string().regex(new RegExp(`^[0-9a-f]{${len}}$`));

const deploymentSchema = z.object({
  network: z.literal("preprod"),
  walletAddress: z.string().min(1),
  walletPolicy: hashHex(56),
  walletTokenName: z.string().regex(/^[0-9a-f]*$/),
  settingsPolicy: hashHex(56),
  settingsTokenName: z.string().regex(/^[0-9a-f]*$/),
  limitsPolicy: hashHex(56),
  recoveryAddress: z.string().min(1),
  capMenu: z
    .array(
      z.object({
        lovelace: z.string().regex(/^[0-9]+$/),
        scriptHash: hashHex(56),
      }),
    )
    .min(1),
  owners: z.array(hashHex(56)).min(1),
  agentKeyHash: hashHex(56),
}) satisfies z.ZodType<LeashDeployment>;

export type DeploymentLoadResult =
  | { status: "ok"; deployment: LeashDeployment }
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
  // A dev server's SPA fallback (or a static host's own) answers an unknown
  // path with index.html and status 200, so an HTML response here means
  // "no file", not "an invalid one".
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) {
    return { status: "missing" };
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    return { status: "invalid", error: "deployments/preprod.json no es JSON válido." };
  }

  const parsed = deploymentSchema.safeParse(json);
  if (!parsed.success) {
    return { status: "invalid", error: parsed.error.issues.map((i) => i.message).join("; ") };
  }
  return { status: "ok", deployment: parsed.data };
}
