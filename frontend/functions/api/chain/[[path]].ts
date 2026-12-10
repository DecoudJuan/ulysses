// Catch-all Cloudflare Pages Function for /api/chain/* — see
// src/server/chainProxy.ts for why this proxy exists (Koios CORS gap).
import { handleChainProxy } from "../../../src/server/chainProxy";

interface Env {
  DEMETER_API_KEY?: string;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const pathSuffix = url.pathname.replace(/^\/api\/chain/, "");
  return handleChainProxy(context.request, pathSuffix, {
    DEMETER_API_KEY: context.env.DEMETER_API_KEY,
  });
};
