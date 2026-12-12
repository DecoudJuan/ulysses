import { useEffect, useState } from "react";

const TIP_POLL_MS = 30_000;

/**
 * The newest preprod block, from Koios /tip through the same-origin chain
 * proxy. One small GET every 30 s while the tab is visible; null until the
 * first answer or if the proxy does not answer (the band then omits it).
 */
export function useChainTip(): number | null {
  const [block, setBlock] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      fetch(`${location.origin}/api/chain/tip`)
        .then((r) => (r.ok ? r.json() : null))
        .then((rows: { block_no?: number }[] | null) => {
          const n = rows?.[0]?.block_no;
          if (!cancelled && typeof n === "number") setBlock(n);
        })
        .catch(() => {});
    };
    read();
    const id = window.setInterval(read, TIP_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);
  return block;
}
