import { useRef, useState } from "react";

const HOLD_MS = 1200;

// A real tx Lace has to sign, so pausing needs a deliberate 1.2s press-and-
// hold rather than a click — diseno-ui.md §2. The hold's timing is a
// safeguard, not decoration: prefers-reduced-motion only smooths/unsmooths
// the fill (via the global transition-duration override in index.css), it
// never shortens the 1200ms itself.
export function HoldToPauseButton({
  disabled,
  onComplete,
  onHoldStart,
  onHoldCancel,
}: {
  disabled?: boolean;
  onComplete: () => void;
  onHoldStart?: () => void;
  onHoldCancel?: () => void;
}) {
  const [progress, setProgress] = useState(0);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number | null>(null);
  const firedRef = useRef(false);

  function step(ts: number) {
    if (startRef.current === null) startRef.current = ts;
    const p = Math.min(1, (ts - startRef.current) / HOLD_MS);
    setProgress(p);
    if (p >= 1) {
      if (!firedRef.current) {
        firedRef.current = true;
        onComplete();
      }
      return;
    }
    rafRef.current = requestAnimationFrame(step);
  }

  function handleDown() {
    if (disabled) return;
    firedRef.current = false;
    startRef.current = null;
    onHoldStart?.();
    rafRef.current = requestAnimationFrame(step);
  }

  function cancel() {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    startRef.current = null;
    if (progress > 0 && progress < 1) onHoldCancel?.();
    setProgress(0);
  }

  return (
    <button
      type="button"
      className="btn btn-small hold-pause-btn"
      disabled={disabled}
      title={disabled ? "Conectá con Lace como dueño para pausar al agente." : "Mantené presionado 1,2s para pausar"}
      onPointerDown={handleDown}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
    >
      <span className="hold-pause-fill" style={{ transform: `scaleX(${progress})` }} aria-hidden="true" />
      Pausar agente
    </button>
  );
}
