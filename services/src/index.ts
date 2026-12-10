/** Cloudflare Worker entry: the real network behind `handle` (see app.ts). */
import { type Env, handle, type World } from "./app";

interface WorkerEnv extends Env {
  /** Koios REST base, e.g. https://preprod.koios.rest/api/v1 */
  KOIOS_URL: string;
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const world: World = {
      async submit(tx) {
        const res = await fetch(`${env.KOIOS_URL}/submittx`, {
          method: "POST",
          headers: { "content-type": "application/cbor" },
          body: tx as never,
        });
        const text = await res.text();
        if (!res.ok) throw new Error(text);
        return text.replace(/"/g, "").trim();
      },
      async confirmed(txHash) {
        const res = await fetch(`${env.KOIOS_URL}/tx_status`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ _tx_hashes: [txHash] }),
        });
        if (!res.ok) return false;
        const rows = (await res.json()) as { num_confirmations: number | null }[];
        return (rows[0]?.num_confirmations ?? 0) >= 1;
      },
      now: () => Date.now(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    };
    return handle(request, env, world);
  },
};
