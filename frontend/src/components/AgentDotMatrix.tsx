import { useEffect, useState } from "react";

export type AgentState = "reposo" | "pensando" | "pagando" | "feliz" | "bloqueado" | "pausado";

const COLS = 16;
const ROWS = 10;

export const STATE_LABEL: Record<AgentState, string> = {
  reposo: "en reposo",
  pensando: "pensando",
  pagando: "pagando",
  feliz: "listo",
  bloqueado: "frenado por el contrato",
  pausado: "congelado",
};

export const MOOD: Record<AgentState, string> = {
  reposo: "#7a9bff",
  pensando: "#7a9bff",
  pagando: "#7a9bff",
  feliz: "#3ddc97",
  bloqueado: "#ff5a4f",
  pausado: "#ffc24a",
};

type Dot = [number, number];

function row(r: number, c0: number, c1: number): Dot[] {
  const out: Dot[] = [];
  for (let c = c0; c <= c1; c++) out.push([r, c]);
  return out;
}
function block(r0: number, r1: number, c0: number, c1: number): Dot[] {
  let out: Dot[] = [];
  for (let r = r0; r <= r1; r++) out = out.concat(row(r, c0, c1));
  return out;
}
function cross(c0: number): Dot[] {
  return [[2, c0], [2, c0 + 3], [3, c0 + 1], [3, c0 + 2], [4, c0 + 1], [4, c0 + 2], [5, c0], [5, c0 + 3]];
}
/** Two block eyes, shifted by dc columns, with a mouth. */
function eyes(dc: number, mouth: Dot[]): Dot[] {
  return block(2, 5, 3 + dc, 4 + dc).concat(block(2, 5, 11 + dc, 12 + dc), mouth);
}

// Faces from the approved prototype (16x10 grid, picked by hand). Each state
// has a few frames; the component cycles them so the agent looks alive.
const FRAMES: Record<AgentState, Dot[][]> = {
  reposo: [
    eyes(0, row(7, 6, 9)),
    // blink
    row(5, 3, 4).concat(row(5, 11, 12), row(7, 6, 9)),
  ],
  pensando: [
    block(1, 3, 4, 5).concat(block(1, 3, 12, 13), row(7, 9, 10)),
    block(1, 3, 2, 3).concat(block(1, 3, 10, 11), row(7, 5, 6)),
  ],
  pagando: [
    eyes(1, row(7, 7, 9)),
    eyes(1, row(7, 7, 9).concat([[8, 10]])),
    eyes(1, row(7, 7, 9).concat([[8, 11]])),
    eyes(1, row(7, 7, 9).concat([[8, 12]])),
  ],
  feliz: [
    ([[3, 2], [3, 5], [3, 10], [3, 13]] as Dot[]).concat(row(2, 3, 4), row(2, 11, 12), [[6, 5], [6, 10]], row(7, 6, 9)),
  ],
  bloqueado: [cross(2).concat(cross(10), row(7, 6, 9), [[8, 5], [8, 10]])],
  pausado: [row(4, 2, 5).concat(row(4, 10, 13), row(7, 7, 8))],
};

/** How long each frame stays, per state; the first value is the resting frame. */
const TIMING: Record<AgentState, number[]> = {
  reposo: [3400, 140],
  pensando: [520, 520],
  pagando: [180, 180, 180, 180],
  feliz: [1000],
  bloqueado: [1000],
  pausado: [1000],
};

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
  );
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

export function AgentDotMatrix({ state, detail }: { state: AgentState; detail?: string }) {
  const reduced = usePrefersReducedMotion();
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    setFrame(0);
    if (reduced || FRAMES[state].length < 2) return;
    let i = 0;
    let timer = 0;
    const step = () => {
      timer = window.setTimeout(() => {
        i = (i + 1) % FRAMES[state].length;
        setFrame(i);
        step();
      }, TIMING[state][i]);
    };
    step();
    return () => window.clearTimeout(timer);
  }, [state, reduced]);

  const face = FRAMES[state][Math.min(frame, FRAMES[state].length - 1)];
  const lit = new Set(face.map(([r, c]) => `${r},${c}`));
  const mood = MOOD[state];

  const dots = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const on = lit.has(`${r},${c}`);
      dots.push(
        <span
          key={`${r}-${c}`}
          className={on ? "dot dot-on" : "dot"}
          style={on ? { background: mood, boxShadow: `0 0 10px ${mood}` } : undefined}
        />,
      );
    }
  }

  return (
    <div className="agent" data-state={state}>
      <div className="agent-face well" role="img" aria-label={`Agente: ${STATE_LABEL[state]}`}>
        {dots}
      </div>
      <div className="agent-meta">
        <span className="agent-name">agente-01</span>
        <span className="agent-state" style={{ color: mood }}>
          <span className="agent-state-dot" style={{ background: mood }} aria-hidden="true" />
          {detail ?? STATE_LABEL[state]}
        </span>
      </div>
    </div>
  );
}
