// The "Cláusulas" tab of Ajustes: every clause of the contract, whether it is
// in force, and the ones the owner may add or take out. Values are edited in
// the other tabs; this one only switches optional clauses on and off.

import { useLang } from "../lib/lang";

type State = "on" | "off";

// Per clause, by number: [title, text, label of the fixed ones ("" when optional)].
const T = {
  es: {
    help: "Sumá o sacá cláusulas opcionales. Las fijas las garantiza la fábrica o el protocolo: ningún dueño las puede sacar.",
    change: "Cambiar",
    soon: "Llega con el próximo deploy",
    remove: "Quitar",
    add: "Agregar",
    fixed: "Fija",
    rows: [
      ["Tope por período", "Lo máximo que el agente gasta por hora.", "La pide la fábrica"],
      ["Solo comercios de la lista", "El agente solo le paga a las direcciones que agregaste.", "Base del contrato"],
      ["Nunca a sí mismo", "No puede pagarse ni pagarle a su propia llave.", "Parte de la wallet"],
      ["Se puede congelar", "Con tu Lace frenás todo con un toque.", "Parte de la wallet"],
      ["Firma para pagos grandes", "Arriba de un monto, el pago espera tu aprobación.", ""],
      ["Límites de fábrica", "Ningún cambio puede pasar los techos de la fábrica.", "Parte de la wallet"],
      ["Comisión del protocolo", "0,3 % de cada pago, mínimo 1 tADA. La fija el protocolo para todas las wallets.", "La fija el protocolo"],
      ["Tope por pago", "Ningún pago solo mueve más que esto.", ""],
      ["Tope por comercio", "Cada comercio cobra como mucho su propio tope por hora.", ""],
      ["Horario permitido", "El agente paga solo dentro de una franja del día.", ""],
      ["Pagos por período", "Como mucho esta cantidad de pagos por hora.", ""],
      ["Vencimiento de la llave", "Desde una fecha, el agente ya no puede pagar.", ""],
    ],
  },
  en: {
    help: "Add or remove optional clauses. The fixed ones are guaranteed by the factory or the protocol: no owner can remove them.",
    change: "Change",
    soon: "Arrives with the next deploy",
    remove: "Remove",
    add: "Add",
    fixed: "Fixed",
    rows: [
      ["Cap per period", "The most the agent spends per hour.", "Required by the factory"],
      ["Only merchants on the list", "The agent only pays the addresses you added.", "Base of the contract"],
      ["Never to itself", "It cannot pay itself or its own key.", "Part of the wallet"],
      ["Can be frozen", "With your Lace you stop everything with one tap.", "Part of the wallet"],
      ["Signature for large payments", "Above an amount, the payment waits for your approval.", ""],
      ["Factory limits", "No change can go over the factory ceilings.", "Part of the wallet"],
      ["Protocol fee", "0.3 % of each payment, minimum 1 tADA. The protocol sets it for all wallets.", "Set by the protocol"],
      ["Cap per payment", "No single payment moves more than this.", ""],
      ["Cap per merchant", "Each merchant gets at most its own cap per hour.", ""],
      ["Allowed hours", "The agent only pays within a window of the day.", ""],
      ["Payments per period", "At most this many payments per hour.", ""],
      ["Key expiry", "From a date on, the agent can no longer pay.", ""],
    ],
  },
} as const;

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
  toggle?: keyof ClauseToggles;
  goTo?: GoTo;
}

type GoTo = "topes" | "comercios" | "porComercio" | "tiempo";

const ROWS: Row[] = [
  {
    n: 1,
    goTo: "topes",
  },
  {
    n: 2,
    goTo: "comercios",
  },
  {
    n: 3,
  },
  {
    n: 4,
  },
  {
    n: 5,
    toggle: "approval",
    goTo: "topes",
  },
  {
    n: 6,
  },
  {
    n: 7,
  },
  {
    n: 8,
    toggle: "paymentCap",
    goTo: "topes",
  },
  {
    n: 9,
    toggle: "merchantCaps",
    goTo: "porComercio",
  },
  {
    n: 10,
    toggle: "hours",
    goTo: "tiempo",
  },
  {
    n: 11,
    toggle: "payCount",
    goTo: "tiempo",
  },
  {
    n: 12,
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
  const t = T[useLang().lang];
  return (
    <section className="clauses-tab">
      <p className="setting-help">{t.help}</p>
      <ul className="clause-admin">
        {ROWS.map((r) => {
          const [title, text, fixed] = t.rows[r.n - 1];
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
                <strong>{title}</strong>
                <span>{text}</span>
              </div>
              <div className="clause-admin-actions">
                {r.goTo && state === "on" && (
                  <button className="btn-ghost" onClick={() => onGoTo(r.goTo!)}>
                    {t.change}
                  </button>
                )}
                {r.toggle && unavailable.includes(r.toggle) && state === "off" ? (
                  <span className="clause-fixed">{t.soon}</span>
                ) : r.toggle ? (
                  <button
                    className={`btn btn-small${state === "on" ? "" : " btn-primary"}`}
                    onClick={() =>
                      onToggle(r.toggle!, state === "on" ? "off" : "on")
                    }
                  >
                    {state === "on" ? t.remove : t.add}
                  </button>
                ) : (
                  <span className="clause-fixed" title={fixed}>
                    {t.fixed}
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
