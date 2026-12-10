export type AgentState = "reposo" | "pensando" | "pagando" | "feliz" | "bloqueado" | "pausado";

const COLS = 16;
const ROWS = 10;
const PITCH = 10;

const STATE_LABEL: Record<AgentState, string> = {
  reposo: "en reposo",
  pensando: "pensando",
  pagando: "pagando",
  feliz: "listo",
  bloqueado: "frenado por el contrato",
  pausado: "congelado",
};

const MOOD: Record<AgentState, string> = {
  reposo: "var(--color-accent)",
  pensando: "var(--color-accent)",
  pagando: "var(--color-accent)",
  feliz: "#3ddc97",
  bloqueado: "#ff5a4f",
  pausado: "#ffc24a",
};

// Same coordinate-drawn glyph approach as the approved design reference: a
// minimal "face" per state on a 16x10 dot grid, picked out by hand, not an
// algorithmic sweep/equalizer. No per-dot glow (dropped per the "without
// the glossy part" ask) — just lit vs. dim.
function row(r: number, c0: number, c1: number): [number, number][] {
  const out: [number, number][] = [];
  for (let c = c0; c <= c1; c++) out.push([r, c]);
  return out;
}
function block(r0: number, r1: number, c0: number, c1: number): [number, number][] {
  let out: [number, number][] = [];
  for (let r = r0; r <= r1; r++) out = out.concat(row(r, c0, c1));
  return out;
}
function cross(c0: number): [number, number][] {
  return [
    [2, c0],
    [2, c0 + 3],
    [3, c0 + 1],
    [3, c0 + 2],
    [4, c0 + 1],
    [4, c0 + 2],
    [5, c0],
    [5, c0 + 3],
  ];
}

const FACE: Record<AgentState, [number, number][]> = {
  reposo: block(2, 5, 3, 4).concat(block(2, 5, 11, 12), row(7, 6, 9)),
  pensando: block(1, 3, 4, 5).concat(block(1, 3, 12, 13), row(7, 9, 10)),
  pagando: block(2, 5, 4, 5).concat(block(2, 5, 12, 13), row(7, 7, 9)),
  feliz: ([[3, 2], [3, 5], [3, 10], [3, 13]] as [number, number][]).concat(
    row(2, 3, 4),
    row(2, 11, 12),
    [[6, 5], [6, 10]],
    row(7, 6, 9),
  ),
  bloqueado: cross(2).concat(cross(10), row(7, 6, 9), [[8, 5], [8, 10]]),
  pausado: row(4, 2, 5).concat(row(4, 10, 13), row(7, 7, 8)),
};

export function AgentDotMatrix({ state, detail }: { state: AgentState; detail?: string }) {
  const lit = new Set(FACE[state].map(([r, c]) => `${r},${c}`));
  const mood = MOOD[state];
  const blink = state === "pensando" || state === "pagando";

  const dots = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      dots.push(
        <circle
          key={`${r}-${c}`}
          cx={c * PITCH + PITCH / 2}
          cy={r * PITCH + PITCH / 2}
          r={3}
          fill={lit.has(`${r},${c}`) ? mood : "rgba(255,255,255,.08)"}
        />,
      );
    }
  }

  return (
    <div className="agent-block">
      <svg
        className="agent-dotmatrix"
        width={COLS * PITCH}
        height={ROWS * PITCH}
        viewBox={`0 0 ${COLS * PITCH} ${ROWS * PITCH}`}
        role="img"
        aria-label={`Agente: ${STATE_LABEL[state]}`}
      >
        {dots}
      </svg>
      <div className="agent-status-label">
        <span className="agent-status-name">agente-01</span>
        <span className={`agent-status-state${blink ? " is-blink" : ""}`} style={{ color: mood }}>
          {detail ?? STATE_LABEL[state]}
        </span>
      </div>
    </div>
  );
}
