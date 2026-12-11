import { txFromApprovalFragment } from "ulysses-off-chain";

export type ApprovalRoute = { kind: "id"; id: string } | { kind: "fragment"; wallet: string; tx: string };

/**
 * `#/approve/<id>` (this app's own links, the id is the server queue's,
 * which is the tx hash) or the `#wallet=...&tx=...` fragment documented in
 * off-chain/src/ulysses/queue.ts (produced by the CLI/MCP path) — either
 * way the owner lands on a page that decodes the transaction itself.
 *
 * Kept in its own module, not ApprovalPage.tsx: main.tsx needs it
 * statically (to decide which page to render) without pulling in
 * ApprovalPage's own component code, which is otherwise lazy-loaded.
 */
export function parseApprovalRoute(hash: string): ApprovalRoute | null {
  const bare = hash.replace(/^#\/?/, "");
  const idMatch = /^approve\/([^/?&#]+)/.exec(bare);
  if (idMatch) return { kind: "id", id: decodeURIComponent(idMatch[1]!) };
  const fragment = txFromApprovalFragment(hash);
  return fragment ? { kind: "fragment", ...fragment } : null;
}
