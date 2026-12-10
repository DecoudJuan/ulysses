import type { Plugin } from "vite";
import { Readable } from "node:stream";
import { handleAgentChat, type AgentEnv } from "./src/server/agentRoute.js";

// Dev-time counterpart of functions/api/chat.ts: same handler, running
// inside the Vite dev server's own Node process instead of Cloudflare's
// edge, so LLM_API_KEY (loaded from .env.local, never VITE_-prefixed) never
// reaches the browser either way.
export function ulyssesAgentDevPlugin(env: AgentEnv): Plugin {
  return {
    name: "ulysses-agent-dev-proxy",
    configureServer(server) {
      server.middlewares.use("/api/chat", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("Method not allowed");
          return;
        }
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);

          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === "string") headers.set(key, value);
            else if (Array.isArray(value)) headers.set(key, value.join(", "));
          }

          const request = new Request("http://localhost/api/chat", {
            method: "POST",
            headers,
            body: Buffer.concat(chunks),
          });

          const response = await handleAgentChat(request, env);
          res.statusCode = response.status;
          response.headers.forEach((value: string, key: string) => res.setHeader(key, value));
          if (response.body) {
            Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream).pipe(res);
          } else {
            res.end();
          }
        } catch (err) {
          res.statusCode = 500;
          res.end(err instanceof Error ? err.message : "Internal error");
        }
      });
    },
  };
}
