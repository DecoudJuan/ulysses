import type { AgentState } from "./AgentDotMatrix";
import { MOOD, STATE_LABEL } from "./AgentDotMatrix";

// The agent as its own corporate card, with eyes (from the "formas de
// mostrar al agente" canvas): freezing the wallet is freezing the card.
const EYE: Record<AgentState, { w: string; h: string; r: string; align: string }> = {
  reposo: { w: "10px", h: "22px", r: "5px", align: "flex-end" },
  pensando: { w: "10px", h: "12px", r: "5px", align: "flex-start" },
  pagando: { w: "10px", h: "22px", r: "5px", align: "flex-end" },
  feliz: { w: "14px", h: "10px", r: "10px 10px 0 0", align: "center" },
  pausado: { w: "12px", h: "3px", r: "2px", align: "center" },
  bloqueado: { w: "0", h: "0", r: "0", align: "center" },
};

const TILT: Record<AgentState, string> = {
  reposo: "none",
  pensando: "rotate(-2deg)",
  pagando: "rotateY(-14deg) rotate(-6deg) translateY(-6px)",
  feliz: "none",
  bloqueado: "rotate(2deg)",
  pausado: "none",
};

export function AgentTarjeta({
  state,
  last4,
  capText,
  clauseN,
}: {
  state: AgentState;
  last4: string;
  capText: string;
  clauseN?: number;
}) {
  const mood = state === "pausado" ? "#9cc8f0" : MOOD[state];
  const eye = EYE[state];
  const happy = state === "feliz";
  const ring = happy ? "rgba(61,220,151,.7)" : state === "bloqueado" ? "rgba(255,90,79,.8)" : "transparent";
  const halo = happy
    ? "rgba(61,220,151,.35)"
    : state === "bloqueado"
      ? "rgba(255,90,79,.4)"
      : state === "pagando"
        ? "rgba(77,124,255,.35)"
        : "transparent";

  return (
    <div className="tarjeta-wrap" role="img" aria-label={`Agente: ${STATE_LABEL[state]}`}>
      <div
        className="tarjeta"
        style={{
          transform: TILT[state],
          boxShadow: `inset 0 1px 0 rgba(255,255,255,.35), 0 0 0 1px ${ring}, 0 0 40px ${halo}, 0 30px 60px -25px rgba(0,0,0,.9)`,
        }}
      >
        <div className="tarjeta-sheen" />
        <span className="tarjeta-brand">ULYSSES</span>
        <div className="tarjeta-chip">
          <div />
        </div>
        <div className="tarjeta-eyes">
          {[0, 1].map((i) => (
            <div key={i} className="tarjeta-eye" style={{ alignItems: eye.align }}>
              {state === "bloqueado" ? (
                <>
                  <span className="tarjeta-x" style={{ transform: "rotate(45deg)" }} />
                  <span className="tarjeta-x" style={{ transform: "rotate(-45deg)" }} />
                </>
              ) : (
                <span
                  style={{
                    width: eye.w,
                    height: eye.h,
                    borderRadius: eye.r,
                    background: happy ? "transparent" : mood,
                    borderTop: happy ? `4px solid ${mood}` : "0",
                    boxShadow: happy ? "none" : `0 0 10px ${mood}`,
                  }}
                />
              )}
            </div>
          ))}
        </div>
        {state === "pagando" && (
          <div className="tarjeta-tap" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        )}
        <span className="tarjeta-number">•••• •••• •••• {last4}</span>
        <div className="tarjeta-foot">
          <span>AGENTE</span>
          <span>{capText}</span>
        </div>
        {(happy || state === "bloqueado") && (
          <span className={`tarjeta-stamp${happy ? " is-ok" : ""}`}>
            {happy ? "APROBADA" : `DECLINADA${clauseN ? ` · §${clauseN}` : ""}`}
          </span>
        )}
        {state === "pausado" && <div className="tarjeta-frost">Congelada por el dueño</div>}
      </div>
      <span className="agent-state" style={{ color: mood }}>
        <span className="agent-state-dot" style={{ background: mood }} aria-hidden="true" />
        {STATE_LABEL[state]}
      </span>
    </div>
  );
}
