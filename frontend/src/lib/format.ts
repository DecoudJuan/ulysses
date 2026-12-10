const LOVELACE_PER_ADA = 1_000_000n;

export function formatAda(lovelace: bigint): string {
  const whole = lovelace / LOVELACE_PER_ADA;
  const frac = lovelace % LOVELACE_PER_ADA;
  if (frac === 0n) return `${whole} tADA`;
  const fracStr = frac.toString().padStart(6, "0").replace(/0+$/, "");
  return `${whole}.${fracStr} tADA`;
}

export function shortAddress(address: string): string {
  if (address.length <= 16) return address;
  return `${address.slice(0, 10)}…${address.slice(-6)}`;
}

export function formatCountdown(untilMs: number): string {
  const diff = Math.max(0, untilMs - Date.now());
  const h = Math.floor(diff / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  const s = Math.floor((diff % 60_000) / 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
