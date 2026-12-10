import type { Plugin } from "vite";
import { handleChainProxy, type ChainProxyEnv } from "./src/server/chainProxy.js";

// Dev-time counterpart of functions/api/chain/[[path]].ts.
export function ulyssesChainProxyDevPlugin(env: ChainProxyEnv = {}): Plugin {
  return {
    name: "ulysses-chain-proxy-dev",
    configureServer(server) {
      server.middlewares.use("/api/chain", async (req, res) => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);

          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === "string") headers.set(key, value);
            else if (Array.isArray(value)) headers.set(key, value.join(", "));
          }

          const url = new URL(req.url ?? "/", "http://localhost");
          const request = new Request(`http://localhost/api/chain${url.pathname}${url.search}`, {
            method: req.method,
            headers,
            body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
          });

          const pathSuffix = url.pathname;
          const response = await handleChainProxy(request, pathSuffix, env);
          res.statusCode = response.status;
          response.headers.forEach((value: string, key: string) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          res.statusCode = 500;
          res.end(err instanceof Error ? err.message : "Internal error");
        }
      });
    },
  };
}
