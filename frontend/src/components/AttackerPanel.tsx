export type AttackKind = "steal" | "selfpay" | "overspend" | "unknown";

const ATTACKS: { kind: AttackKind; label: string }[] = [
  { kind: "steal", label: "Robar todo" },
  { kind: "selfpay", label: "Pagarme a mí" },
  { kind: "overspend", label: "Gastar de más" },
  { kind: "unknown", label: "Pagar a un desconocido" },
];

// Real agent-key payments against the real rules (diseno-ui.md §2: "usan la
// llave real del agente; es la garantía de la demo"), not a simulation —
// each button calls runAttackerPayment(kind) in App.tsx, which reuses
// runPayment directly so a real rejection (and the full choreography) fires.
export function AttackerPanel({
  disabled,
  busy,
  onAttack,
}: {
  disabled?: boolean;
  busy?: boolean;
  onAttack: (kind: AttackKind) => void;
}) {
  if (disabled) return null;
  return (
    <details className="attacker-panel">
      <summary>Modo atacante</summary>
      <div className="attacker-grid">
        {ATTACKS.map((a) => (
          <button key={a.kind} type="button" className="btn btn-small" disabled={busy} onClick={() => onAttack(a.kind)}>
            {a.label}
          </button>
        ))}
      </div>
    </details>
  );
}
