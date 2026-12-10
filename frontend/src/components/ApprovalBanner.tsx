import type { ApprovalRequest } from "../agent/useApprovalQueue";
import { formatAda, shortAddress } from "../lib/format";

export function ApprovalBanner({
  queue,
  onApprove,
  onReject,
}: {
  queue: ApprovalRequest[];
  onApprove: (req: ApprovalRequest) => void;
  onReject: (req: ApprovalRequest) => void;
}) {
  if (queue.length === 0) return null;
  const req = queue[0];

  return (
    <div className="notice notice-warn approval-banner">
      <span>
        El agente pide tu aprobación: pagar {formatAda(req.lovelace)} a {shortAddress(req.to)}.
      </span>
      <span className="approval-actions">
        <button className="btn btn-small" onClick={() => onApprove(req)}>
          Aprobar con Lace
        </button>
        <button className="btn btn-small btn-link" onClick={() => onReject(req)}>
          Rechazar
        </button>
      </span>
    </div>
  );
}
