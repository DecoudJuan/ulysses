export const PAY_TOOLS = new Set(["pay", "check_weather", "fetch_data", "use_gpu"]);

const TOOL_LABEL: Record<string, string> = {
  get_balance: "Consultó el saldo",
  get_rules: "Leyó las reglas",
  get_history: "Leyó el historial",
  pay: "Pagó",
  check_weather: "Pagó y consultó clima-api",
  fetch_data: "Pagó y consultó datos-api",
  use_gpu: "Pidió la GPU de gpu-api",
  request_approval: "Pidió tu aprobación",
};

/**
 * What the chat shows for a tool call. A paying tool says what really
 * happened: "Pagó" only with a transaction, never for a pending approval or
 * an error.
 */
export function toolLabel(toolName: string, state: string, output?: { txHash?: string; status?: string }): string {
  const base = TOOL_LABEL[toolName] ?? toolName;
  if (!PAY_TOOLS.has(toolName)) return base;
  if (state === "output-error") return "Intentó pagar";
  if (state !== "output-available") return "Pagando…";
  if (output?.status === "pending_approval") return "Pidió tu aprobación";
  if (output?.txHash) return base;
  return toolName === "use_gpu" ? base : "Consultó sin pagar";
}
