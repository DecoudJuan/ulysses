import type { Lang } from "./lang";

/** What the agent is doing now, derived in App from the wallet, the chat and the last payment. */
export type AgentState = "reposo" | "pensando" | "pagando" | "feliz" | "bloqueado" | "pausado";

const T = {
  es: {
    reposo: "Agente en reposo",
    pensando: "Agente pensando",
    pagando: "Agente pagando",
    feliz: "Pago enviado",
    bloqueado: "Frenado por el contrato",
    bloqueadoN: (n: number) => `Frenado por el contrato, §${n}`,
    pausado: "Wallet congelada",
  },
  en: {
    reposo: "Agent idle",
    pensando: "Agent thinking",
    pagando: "Agent paying",
    feliz: "Payment sent",
    bloqueado: "Stopped by the contract",
    bloqueadoN: (n: number) => `Stopped by the contract, §${n}`,
    pausado: "Wallet frozen",
  },
} as const;

/** The band's status line: "Agente en reposo", "Agent paying", "Stopped by the contract, §2"… */
export function agentStateLabel(state: AgentState, clauseN?: number, lang: Lang = "es"): string {
  const t = T[lang];
  switch (state) {
    case "bloqueado":
      return clauseN ? t.bloqueadoN(clauseN) : t.bloqueado;
    default:
      return t[state];
  }
}
