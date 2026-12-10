import type { CSSProperties } from "react";

export type AgentState = "reposo" | "pensando" | "pagando" | "bloqueado" | "pausado";

const GRID = 9;
const PITCH = 10;
const SIZE = GRID * PITCH;

const STATE_LABEL: Record<AgentState, string> = {
  reposo: "en reposo",
  pensando: "pensando…",
  pagando: "pagando…",
  bloqueado: "bloqueado",
  pausado: "pausado: no puede gastar",
};

// Hand-drawn SVG, not Matrix Rain (diseno-ui.md explicitly rules that
// cliché out). One shared coordinate system with RejectionLineOverlay.
// Each state is a CSS class on the root <svg>; the dots themselves never
// carry the only signal — a text label always sits next to them.
export function AgentDotMatrix({ state, detail }: { state: AgentState; detail?: string }) {
  const dots = [];
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      dots.push(
        <circle
          key={`${row}-${col}`}
          cx={col * PITCH + PITCH / 2}
          cy={row * PITCH + PITCH / 2}
          r={3}
          style={{ "--row": row, "--col": col } as CSSProperties}
        />,
      );
    }
  }

  return (
    <div className="agent-block">
      <svg
        className={`agent-dotmatrix dot-${state}`}
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={`Agente: ${STATE_LABEL[state]}`}
      >
        {dots}
        {state === "pagando" && <path className="agent-mark" d={`M${SIZE * 0.25} ${SIZE / 2} L${SIZE * 0.6} ${SIZE / 2} M${SIZE * 0.48} ${SIZE * 0.38} L${SIZE * 0.6} ${SIZE / 2} L${SIZE * 0.48} ${SIZE * 0.62}`} />}
        {state === "bloqueado" && (
          <rect className="agent-mark" x={SIZE * 0.36} y={SIZE * 0.42} width={SIZE * 0.28} height={SIZE * 0.24} rx={3} />
        )}
        {state === "pausado" && <rect className="agent-mark" x={SIZE * 0.15} y={SIZE / 2 - 1} width={SIZE * 0.7} height={2} />}
      </svg>
      <div className="agent-status-label">
        <span className="agent-status-name">agente-01</span>
        <span className={`agent-status-state is-${state}`}>{detail ?? STATE_LABEL[state]}</span>
      </div>
    </div>
  );
}
