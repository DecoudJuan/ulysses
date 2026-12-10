import { useCallback, useState } from "react";

export interface ApprovalRequest {
  id: string;
  to: string;
  lovelace: bigint;
  toolCallId: string;
}

export function useApprovalQueue() {
  const [queue, setQueue] = useState<ApprovalRequest[]>([]);

  const request = useCallback((req: Omit<ApprovalRequest, "id">) => {
    setQueue((prev) => [...prev, { ...req, id: `${req.toolCallId}-${Date.now()}` }]);
  }, []);

  const resolve = useCallback((id: string) => {
    setQueue((prev) => prev.filter((r) => r.id !== id));
  }, []);

  return { queue, request, resolve };
}
