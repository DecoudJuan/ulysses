import { useCallback, useState } from "react";

export interface ApprovalRequest {
  id: string;
  to: string;
  lovelace: bigint;
  toolCallId: string;
}

/** Adds a request unless the same payment (destination and amount) is already waiting. */
export function enqueueApproval(queue: ApprovalRequest[], req: Omit<ApprovalRequest, "id">, now = Date.now()): ApprovalRequest[] {
  if (queue.some((r) => r.to === req.to && r.lovelace === req.lovelace)) return queue;
  return [...queue, { ...req, id: `${req.toolCallId}-${now}` }];
}

export function useApprovalQueue() {
  const [queue, setQueue] = useState<ApprovalRequest[]>([]);
  // What the owner decided, for the chat to tell the agent (it never sees
  // the banner): consumed once by the chat column.
  const [notices, setNotices] = useState<string[]>([]);

  const request = useCallback((req: Omit<ApprovalRequest, "id">) => {
    setQueue((prev) => enqueueApproval(prev, req));
  }, []);

  const resolve = useCallback((id: string) => {
    setQueue((prev) => prev.filter((r) => r.id !== id));
  }, []);

  /** Puts a request back at the front (the owner cancelled the signature). */
  const restore = useCallback((req: ApprovalRequest) => {
    setQueue((prev) => (prev.some((r) => r.id === req.id) ? prev : [req, ...prev]));
  }, []);

  const notify = useCallback((text: string) => setNotices((prev) => [...prev, text]), []);

  /** Drops the first notice once the chat has sent it. */
  const shiftNotice = useCallback(() => setNotices((prev) => prev.slice(1)), []);

  return { queue, request, resolve, restore, notices, notify, shiftNotice };
}
