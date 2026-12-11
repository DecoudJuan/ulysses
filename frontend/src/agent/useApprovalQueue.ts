import { useCallback, useRef, useState } from "react";

export interface ApprovalRequest {
  id: string;
  to: string;
  lovelace: bigint;
  toolCallId: string;
}

// #39.1: once a payment is pending (or just resolved), the model can still
// retry the same pay/use_gpu call before the owner acts, or right after —
// this is what stops that retry from ever reaching a second build+submit.
const RESOLVED_COOLDOWN_MS = 3 * 60_000;
const key = (to: string, lovelace: bigint) => `${to}:${lovelace}`;

export function useApprovalQueue() {
  const [queue, setQueue] = useState<ApprovalRequest[]>([]);
  const resolvedAt = useRef<Map<string, number>>(new Map());

  const request = useCallback((req: Omit<ApprovalRequest, "id">) => {
    setQueue((prev) => [...prev, { ...req, id: `${req.toolCallId}-${Date.now()}` }]);
  }, []);

  const resolve = useCallback((id: string) => {
    setQueue((prev) => {
      const req = prev.find((r) => r.id === id);
      if (req) resolvedAt.current.set(key(req.to, req.lovelace), Date.now());
      return prev.filter((r) => r.id !== id);
    });
  }, []);

  const isPendingOrRecent = useCallback(
    (to: string, lovelace: bigint) => {
      const k = key(to, lovelace);
      if (queue.some((r) => r.to === to && r.lovelace === lovelace)) return true;
      const at = resolvedAt.current.get(k);
      if (at === undefined) return false;
      if (Date.now() - at > RESOLVED_COOLDOWN_MS) {
        resolvedAt.current.delete(k);
        return false;
      }
      return true;
    },
    [queue],
  );

  return { queue, request, resolve, isPendingOrRecent };
}
