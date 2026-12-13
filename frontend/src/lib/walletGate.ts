/**
 * Who may set the wallet state on screen. Reads of the chain resolve late: a
 * confirmation of a payment made on the demo can land after the owner opened
 * one of their own wallets, and a background poll started before a payment can
 * land after the payment's own fresher read. Without this, either one puts the
 * wrong numbers on screen (another wallet's balance and rules, or the budget
 * before the payment).
 *
 * `C` is the context a read was made with (one per wallet on screen).
 */
export function walletGate<C, W>(apply: (wallet: W) => void) {
  let current: C | null = null;
  let generation = 0;
  return {
    /** The wallet now on screen (called on every render; a change invalidates reads in flight). */
    show(ctx: C | null): void {
      if (ctx !== current) {
        current = ctx;
        generation += 1;
      }
    },
    /** Whether reads made with `ctx` still belong on screen. */
    isCurrent(ctx: C): boolean {
      return ctx === current;
    },
    /** For a read the user's own action asked for: applied unless another wallet is on screen now. */
    setterFor(ctx: C): (wallet: W) => void {
      return (wallet) => {
        if (ctx !== current) return;
        generation += 1;
        apply(wallet);
      };
    },
    /** For a background read (the poll): also dropped if anything set the wallet since it started. */
    pollFor(ctx: C): (wallet: W) => void {
      const startedAt = generation;
      return (wallet) => {
        if (ctx !== current || startedAt !== generation) return;
        generation += 1;
        apply(wallet);
      };
    },
  };
}
