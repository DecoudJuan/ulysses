// Cloudflare Pages Function — production counterpart of the Vite dev proxy
// (see vite.config.ts's ulyssesAgentDevPlugin). Same handler, different runtime:
// LLM_API_KEY and LLM_MODEL are Pages secrets/vars, never shipped to the
// client bundle. Cloudflare serves this automatically for POST /api/chat.
import { handleAgentChat } from "../../src/server/agentRoute";

interface Env {
  LLM_API_KEY: string;
  LLM_MODEL: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  return handleAgentChat(context.request, {
    LLM_API_KEY: context.env.LLM_API_KEY,
    LLM_MODEL: context.env.LLM_MODEL,
  });
};
