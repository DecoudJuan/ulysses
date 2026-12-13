import type { Lang } from "./lang";
import { safeLang } from "./userMessage";

export const PAY_TOOLS = new Set(["pay", "check_weather", "fetch_data", "use_gpu"]);

const T = {
  es: {
    tools: {
      get_balance: "Consultó el saldo",
      get_rules: "Leyó las reglas",
      get_history: "Leyó el historial",
      pay: "Pagó",
      check_weather: "Pagó y consultó clima-api",
      fetch_data: "Pagó y consultó datos-api",
      use_gpu: "Pidió la GPU de gpu-api",
      request_approval: "Pidió tu aprobación",
    } as Record<string, string>,
    tried: "Intentó pagar",
    paying: "Pagando…",
    approval: "Pidió tu aprobación",
    noPay: "Consultó sin pagar",
  },
  en: {
    tools: {
      get_balance: "Checked the balance",
      get_rules: "Read the rules",
      get_history: "Read the history",
      pay: "Paid",
      check_weather: "Paid and queried clima-api",
      fetch_data: "Paid and queried datos-api",
      use_gpu: "Asked for the GPU of gpu-api",
      request_approval: "Asked for your approval",
    } as Record<string, string>,
    tried: "Tried to pay",
    paying: "Paying…",
    approval: "Asked for your approval",
    noPay: "Queried without paying",
  },
} as const;

/**
 * What the chat shows for a tool call. A paying tool says what really
 * happened: "Pagó" only with a transaction, never for a pending approval or
 * an error.
 */
export function toolLabel(
  toolName: string,
  state: string,
  output?: { txHash?: string; status?: string },
  lang: Lang = safeLang(),
): string {
  const t = T[lang];
  const base = t.tools[toolName] ?? toolName;
  if (!PAY_TOOLS.has(toolName)) return base;
  if (state === "output-error") return t.tried;
  if (state !== "output-available") return t.paying;
  if (output?.status === "pending_approval") return t.approval;
  if (output?.txHash) return base;
  return toolName === "use_gpu" ? base : t.noPay;
}
