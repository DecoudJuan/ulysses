import { useCallback, useRef, useState } from "react";

export interface ApprovalRequest {
  id: string;
  to: string;
  lovelace: bigint;
  toolCallId: string;
  /** The agent-signed transaction, set once it's built (see #34's approval page). */
  tx?: string;
  /** The server queue's id for this request, if it was posted there. */
  queueId?: string;
  /** The wallet (script address) the payment leaves from. Banners show only the open wallet's. */
  wallet?: string;
  /** When the prepared transaction stops being valid (ms), read from its TTL. */
  validUntil?: number | null;
}

// #39.1: once a payment is pending (or just resolved), the model can still
// retry the same pay/use_gpu call before the owner acts, or right after —
// this is what stops that retry from ever reaching a second build+submit.
const RESOLVED_COOLDOWN_MS = 3 * 60_000;
const key = (to: string, lovelace: bigint) => `${to}:${lovelace}`;

export function useApprovalQueue() {
  const [queue, setQueue] = useState<ApprovalRequest[]>([]);
  const resolvedAt = useRef<Map<string, number>>(new Map());
  // What is pending right now, by request id. A ref, not the rendered queue:
  // two tool calls of one model step share the render they started in, and
  // the second one runs (queued behind the first) after the first asked.
  const pendingKeys = useRef<Map<string, string>>(new Map());
  // What the owner decided, for the chat to tell the agent (it never sees
  // the banner): consumed once by the chat column.
  const [notices, setNotices] = useState<string[]>([]);

  const request = useCallback((req: Omit<ApprovalRequest, "id">) => {
    const id = `${req.toolCallId}-${Date.now()}`;
    pendingKeys.current.set(id, key(req.to, req.lovelace));
    setQueue((prev) => [...prev, { ...req, id }]);
    return id;
  }, []);

  const updateRequest = useCallback((id: string, patch: Partial<Pick<ApprovalRequest, "tx" | "queueId" | "validUntil">>) => {
    setQueue((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  /**
   * Takes a request out of the queue. An expired one is dropped without the
   * cooldown: the agent may ask for the same payment again right away.
   */
  const resolve = useCallback((id: string, opts: { expired?: boolean } = {}) => {
    const k = pendingKeys.current.get(id);
    pendingKeys.current.delete(id);
    if (k !== undefined && !opts.expired) resolvedAt.current.set(k, Date.now());
    setQueue((prev) => {
      const req = prev.find((r) => r.id === id);
      if (req && !opts.expired) resolvedAt.current.set(key(req.to, req.lovelace), Date.now());
      return prev.filter((r) => r.id !== id);
    });
  }, []);

  /** Puts a request back at the front (the owner cancelled the signature). */
  const restore = useCallback((req: ApprovalRequest) => {
    pendingKeys.current.set(req.id, key(req.to, req.lovelace));
    resolvedAt.current.delete(key(req.to, req.lovelace));
    setQueue((prev) => (prev.some((r) => r.id === req.id) ? prev : [req, ...prev]));
  }, []);

  const isPendingOrRecent = useCallback(
    (to: string, lovelace: bigint) => {
      const k = key(to, lovelace);
      if ([...pendingKeys.current.values()].includes(k)) return true;
      const at = resolvedAt.current.get(k);
      if (at === undefined) return false;
      if (Date.now() - at > RESOLVED_COOLDOWN_MS) {
        resolvedAt.current.delete(k);
        return false;
      }
      return true;
    },
    [],
  );

  const notify = useCallback((text: string) => setNotices((prev) => [...prev, text]), []);

  /** Drops the first notice once the chat has sent it. */
  const shiftNotice = useCallback(() => setNotices((prev) => prev.slice(1)), []);

  return { queue, request, updateRequest, resolve, restore, isPendingOrRecent, notices, notify, shiftNotice };
}
