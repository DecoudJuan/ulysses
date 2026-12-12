/** What the agent is doing now, derived in App from the wallet, the chat and the last payment. */
export type AgentState = "reposo" | "pensando" | "pagando" | "feliz" | "bloqueado" | "pausado";

/** The band's status line: "Agente en reposo", "Agente pagando", "Frenado por §2"… */
export function agentStateLabel(state: AgentState, clauseN?: number): string {
  switch (state) {
    case "reposo":
      return "Agente en reposo";
    case "pensando":
      return "Agente pensando";
    case "pagando":
      return "Agente pagando";
    case "feliz":
      return "Pago enviado";
    case "bloqueado":
      return clauseN ? `Frenado por el contrato, §${clauseN}` : "Frenado por el contrato";
    case "pausado":
      return "Wallet congelada";
  }
}
