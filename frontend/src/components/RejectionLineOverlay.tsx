import { useEffect, useRef } from "react";
import type { RejectionLine } from "../agent/useRejectionChoreography";

// Fixed-position SVG spanning the viewport; the path itself is drawn once
// per trigger via stroke-dashoffset (classic "line draws itself" technique),
// not re-triggered by React re-renders.
export function RejectionLineOverlay({ line }: { line: RejectionLine | null }) {
  const pathRef = useRef<SVGPathElement | null>(null);

  useEffect(() => {
    const el = pathRef.current;
    if (!el || !line) return;
    const length = el.getTotalLength();
    el.style.transition = "none";
    el.style.strokeDasharray = `${length}`;
    el.style.strokeDashoffset = `${length}`;
    el.getBoundingClientRect(); // force reflow so the transition below applies
    el.style.transition = "stroke-dashoffset 250ms ease-out";
    el.style.strokeDashoffset = "0";
  }, [line]);

  if (!line) return null;

  const midX = (line.x1 + line.x2) / 2;
  const d = `M ${line.x1} ${line.y1} C ${midX} ${line.y1}, ${midX} ${line.y2}, ${line.x2} ${line.y2}`;

  return (
    <svg className="rejection-line-overlay" aria-hidden="true">
      <path ref={pathRef} d={d} />
    </svg>
  );
}
