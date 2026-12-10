import { HoldToPauseButton } from "./HoldToPauseButton";

// Pausing is a real tx Lace has to sign, so it needs the 1.2s hold
// (diseno-ui.md §2) — resuming has no equivalent risk story (the amber
// banner already explains why it's paused), so it stays a plain click.
export function FreezeToggle({
  frozen,
  canToggle,
  onToggle,
  onHoldStart,
  onHoldCancel,
}: {
  frozen: boolean;
  canToggle: boolean;
  onToggle: () => void;
  onHoldStart?: () => void;
  onHoldCancel?: () => void;
}) {
  if (frozen) {
    return (
      <button
        className="btn btn-small btn-warn"
        disabled={!canToggle}
        title={canToggle ? undefined : "Conectá con Lace como dueño para reanudar al agente."}
        onClick={onToggle}
      >
        Reanudar
      </button>
    );
  }

  return (
    <HoldToPauseButton disabled={!canToggle} onComplete={onToggle} onHoldStart={onHoldStart} onHoldCancel={onHoldCancel} />
  );
}
