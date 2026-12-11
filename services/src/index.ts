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
      async holds(address, unit) {
        const res = await fetch(`${env.KOIOS_URL}/address_assets`, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ _addresses: [address] }),
        });
        if (!res.ok) throw new Error(`Koios ${res.status}`);
        type Asset = { policy_id?: string; asset_name?: string | null; quantity?: string };
        const rows = (await res.json()) as (Asset & { asset_list?: Asset[] })[];
        // Koios answers one row per asset; older versions nest them in asset_list.
        return rows
          .flatMap((r) => r.asset_list ?? [r])
          .some((a) => `${a.policy_id ?? ""}${a.asset_name ?? ""}` === unit && BigInt(a.quantity ?? "0") > 0n);
      },
      now: () => Date.now(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    };
    return handle(request, env, world);
  },
};
