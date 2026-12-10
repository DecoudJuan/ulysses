// Catch-all Cloudflare Pages Function for /api/chain/* — see
// src/server/chainProxy.ts for why this proxy exists (Koios CORS gap).
import { handleChainProxy } from "../../../src/server/chainProxy";

interface Env {
  KOIOS_API_KEY?: string;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const pathSuffix = url.pathname.replace(/^\/api\/chain/, "");
  return handleChainProxy(context.request, pathSuffix, {
    KOIOS_API_KEY: context.env.KOIOS_API_KEY,
  });
};
