import { useEffect, useRef, useState } from "react";

// Hand-built flip-counter (diseno-ui.md §5: "si pesa, a mano" — no animation
// library is installed, and this is small enough not to need one). `value`
// is pre-formatted by the caller to a fixed-width string. `jam` pulses true
// during a rejection: every cell tilts and reverts without the value ever
// changing, visualizing that the budget didn't move.
export function SplitFlapCounter({ value, jam }: { value: string; jam?: boolean }) {
  const chars = value.split("");
  const prevRef = useRef<string[]>(chars);
  const [flipping, setFlipping] = useState<boolean[]>(() => chars.map(() => false));

  useEffect(() => {
    const prev = prevRef.current;
    const changed = chars.map((c, i) => c !== prev[i]);
    if (changed.some(Boolean)) {
      setFlipping(changed);
      const t = window.setTimeout(() => setFlipping(chars.map(() => false)), 220);
      prevRef.current = chars;
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <span className="split-flap" aria-label={value}>
      {chars.map((c, i) => (
        <span
          key={i}
          className={`flap-cell${flipping[i] ? " flap-flipping" : ""}${jam ? " flap-jam" : ""}`}
          aria-hidden="true"
        >
          {c}
        </span>
      ))}
    </span>
  );
}
