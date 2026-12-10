/**
 * Ulysses: the request queue between an agent and its owner (client side).
 *
 * The agent cannot do owner actions. It can leave two things for the owner:
 * a payment it already signed that also needs the owner's signature, and a
 * notice ("I froze the wallet, this is why"). Both go to the Ulysses services
 * Worker (services/), which keeps no secrets: it stores a request under the
 * hash of the transaction's bytes and a notice under the key that signed it.
 *
 * The owner never approves a description. The link below carries the whole
 * transaction in the URL fragment (which browsers do not send to any server),
 * so the app can decode it with `viewTx` and show what it really does even if
 * the queue is unreachable.
 *
 * Browser-safe: used by the MCP server, the CLI and the web app.
 */

/** A payment signed by the agent, waiting for an owner. Mirrors services/src/app.ts. */
export interface QueuedRequest {
  /** The transaction's hash, computed by the queue from its bytes. */
  id: string;
  wallet: string;
  /** The transaction with the agent's signature: what the owner signs. */
  tx: string;
  signedBy: string[];
  requiredSigners: string[];
  /** The agent's own words. Not verified: show apart from the decoded transaction. */
  note: string;
  createdAt: number;
  expiresAt: number;
}

/** A message from the agent to its owner. Every text field is unverified. */
export interface QueuedNotice {
  id: string;
  wallet: string;
  /** Hash of the key that signed the notice: compare with the wallet's agent key. */
  signedBy: string;
  kind: string;
  text: string;
  source: string;
  attempted: { to: string; lovelace: string } | null;
  freezeTx: string | null;
  at: number;
  createdAt: number;
}

/** What the agent signs (CIP-8) to leave a notice. */
export interface NoticeBody {
  wallet: string;
  kind: "injection" | "frozen";
  text: string;
  source: string;
  attempted: { to: string; lovelace: string } | null;
  freezeTx: string | null;
  at: number;
}

const base64url = (hex: string) => {
  let binary = "";
  for (let i = 0; i < hex.length; i += 2) binary += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** The transaction (hex) carried by an approval link's fragment, or null. */
export function txFromApprovalFragment(fragment: string): { wallet: string; tx: string } | null {
  const params = new URLSearchParams(fragment.replace(/^#/, ""));
  const tx = params.get("tx");
  const wallet = params.get("wallet");
  if (!tx || !wallet) return null;
  try {
    const binary = atob(tx.replace(/-/g, "+").replace(/_/g, "/"));
    let hex = "";
    for (let i = 0; i < binary.length; i++) hex += binary.charCodeAt(i).toString(16).padStart(2, "0");
    return { wallet, tx: hex };
  } catch {
    return null;
  }
}

/**
 * The link an owner opens to approve a payment. `appUrl` comes from the
 * deployment record, never from a tool argument. The transaction travels in
 * the fragment.
 */
export function approvalLink(appUrl: string, wallet: string, txHex: string): string {
  return `${appUrl.replace(/\/+$/, "")}/approve#wallet=${encodeURIComponent(wallet)}&tx=${base64url(txHex)}`;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `The queue answered ${res.status}`);
  return body;
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const root = (queueUrl: string) => queueUrl.replace(/\/+$/, "") + "/queue";
const q = (wallet: string) => `?wallet=${encodeURIComponent(wallet)}`;

export const queueClient = (queueUrl: string) => ({
  postRequest: (r: { wallet: string; tx: string; note?: string }) =>
    call<QueuedRequest>(`${root(queueUrl)}/requests`, post(r)),
  listRequests: (wallet: string) => call<QueuedRequest[]>(`${root(queueUrl)}/requests${q(wallet)}`),
  getRequest: (wallet: string, id: string) => call<QueuedRequest>(`${root(queueUrl)}/requests/${id}${q(wallet)}`),
  /** Single use: call it after approving (and submitting) or to reject. */
  removeRequest: (wallet: string, id: string) =>
    call<{ removed: string }>(`${root(queueUrl)}/requests/${id}${q(wallet)}`, { method: "DELETE" }),
  /** `signed` is what a CIP-30 `signData` over `JSON.stringify(notice)` returns. */
  postNotice: (signed: { signature: string; key: string }) =>
    call<QueuedNotice>(`${root(queueUrl)}/notices`, post(signed)),
  listNotices: (wallet: string) => call<QueuedNotice[]>(`${root(queueUrl)}/notices${q(wallet)}`),
  removeNotice: (wallet: string, id: string) =>
    call<{ removed: string }>(`${root(queueUrl)}/notices/${id}${q(wallet)}`, { method: "DELETE" }),
});
