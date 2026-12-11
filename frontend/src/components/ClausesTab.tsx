// The "Cláusulas" tab of Ajustes: every clause of the contract, whether it is
// in force, and the ones the owner may add or take out. Values are edited in
// the other tabs; this one only switches optional clauses on and off.

type State = "on" | "off";

export interface ClauseToggles {
  approval: State;
  paymentCap: State;
  merchantCaps: State;
  hours: State;
  payCount: State;
  expiry: State;
}

interface Row {
  n: number;
  title: string;
  text: string;
  fixed?: string;
  toggle?: keyof ClauseToggles;
  goTo?: GoTo;
}

type GoTo = "topes" | "comercios" | "porComercio" | "tiempo";

const ROWS: Row[] = [
  {
    n: 1,
    title: "Tope por período",
    text: "Lo máximo que el agente gasta por hora.",
    fixed: "La pide la fábrica",
    goTo: "topes",
  },
  {
    n: 2,
    title: "Solo comercios de la lista",
    text: "El agente sólo le paga a las direcciones que agregaste.",
    fixed: "Base del contrato",
    goTo: "comercios",
  },
  {
    n: 3,
    title: "Nunca a sí mismo",
    text: "No puede pagarse ni pagarle a su propia llave.",
    fixed: "Parte de la wallet",
  },
  {
    n: 4,
    title: "Se puede congelar",
    text: "Con tu Lace frenás todo con un toque.",
    fixed: "Parte de la wallet",
  },
  {
    n: 5,
    title: "Firma para pagos grandes",
    text: "Arriba de un monto, el pago espera tu aprobación.",
    toggle: "approval",
    goTo: "topes",
  },
  {
    n: 6,
    title: "Límites de fábrica",
    text: "Ningún cambio puede pasar los techos de la fábrica.",
    fixed: "Parte de la wallet",
  },
  {
    n: 7,
    title: "Comisión del protocolo",
    text: "0,3 % de cada pago, mínimo 1 tADA. La fija el protocolo para todas las wallets.",
    fixed: "La fija el protocolo",
  },
  {
    n: 8,
    title: "Tope por pago",
    text: "Ningún pago solo mueve más que esto.",
    toggle: "paymentCap",
    goTo: "topes",
  },
  {
    n: 9,
    title: "Tope por comercio",
    text: "Cada comercio cobra como mucho su propio tope por hora.",
    toggle: "merchantCaps",
    goTo: "porComercio",
  },
  {
    n: 10,
    title: "Horario permitido",
    text: "El agente paga sólo dentro de una franja del día.",
    toggle: "hours",
    goTo: "tiempo",
  },
  {
    n: 11,
    title: "Pagos por período",
    text: "Como mucho esta cantidad de pagos por hora.",
    toggle: "payCount",
    goTo: "tiempo",
  },
  {
    n: 12,
    title: "Vencimiento de la llave",
    text: "Desde una fecha, el agente ya no puede pagar.",
    toggle: "expiry",
    goTo: "tiempo",
  },
];

export function ClausesTab({
  current,
  draft,
  onToggle,
  onGoTo,
  unavailable = [],
}: {
  unavailable?: (keyof ClauseToggles)[];
  current: ClauseToggles;
  draft: ClauseToggles;
  onToggle: (k: keyof ClauseToggles, next: State) => void;
  onGoTo: (tab: GoTo) => void;
}) {
  return (
    <section className="clauses-tab">
      <p className="setting-help">
        Sumá o sacá cláusulas opcionales. Las fijas las garantiza la fábrica o
        el protocolo: ningún dueño las puede sacar.
      </p>
      <ul className="clause-admin">
        {ROWS.map((r) => {
          const state = r.toggle ? draft[r.toggle] : "on";
          const changed = r.toggle
            ? draft[r.toggle] !== current[r.toggle]
            : false;
          return (
            <li
              key={r.n}
              className={`clause-admin-row${state === "off" ? " is-off" : ""}${changed ? " is-changed" : ""}`}
            >
              <span className="contract-n">§{r.n}</span>
              <div className="clause-admin-text">
                <strong>{r.title}</strong>
                <span>{r.text}</span>
              </div>
              <div className="clause-admin-actions">
                {r.goTo && state === "on" && (
                  <button className="btn-ghost" onClick={() => onGoTo(r.goTo!)}>
                    Cambiar
                  </button>
                )}
                {r.toggle && unavailable.includes(r.toggle) && state === "off" ? (
                  <span className="clause-fixed">Llega con el próximo deploy</span>
                ) : r.toggle ? (
                  <button
                    className={`btn btn-small${state === "on" ? "" : " btn-primary"}`}
                    onClick={() =>
                      onToggle(r.toggle!, state === "on" ? "off" : "on")
                    }
                  >
                    {state === "on" ? "Quitar" : "Agregar"}
                  </button>
                ) : (
                  <span className="clause-fixed" title={r.fixed}>
                    Fija
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
