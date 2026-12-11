/**
 * Whether two rule lists are the same, in the same order: Ajustes compares
 * what it read when it opened with what is on chain right before signing.
 */
export function sameRules(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && stable(a) === stable(b);
}

function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === "bigint") return `${v}n`;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)));
    }
    return v;
  });
}
