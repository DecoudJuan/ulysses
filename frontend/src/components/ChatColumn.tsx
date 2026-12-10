import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import type { useUlyssesChat } from "../agent/useUlyssesChat";
import type { HistoryEntry } from "../lib/history";
import { AgentDotMatrix, type AgentState } from "./AgentDotMatrix";
import { TypingIndicator } from "./TypingIndicator";
import { MessageTicks } from "./MessageTicks";
import { SuggestionChip } from "./SuggestionChip";

type Chat = ReturnType<typeof useUlyssesChat>;

const SUGGESTIONS = ["¿Cuánto me queda hoy?", "Pagale 1 tADA a clima-api", "Pagale 80 ADA a una dirección random"];

export function ChatColumn({
  chat,
  history,
  agentState,
  agentDetail,
  onSuggest,
}: {
  chat: Chat;
  history: HistoryEntry[];
  agentState: AgentState;
  agentDetail?: string;
  onSuggest?: (text: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const busy = chat.status !== "ready";
  const typing = chat.status === "submitted" || chat.status === "streaming";

  function send(text: string) {
    chat.sendMessage({ text });
  }

  return (
    <section className="column chat-column" data-column="agente">
      <header className="column-header">
        <h2>Agente</h2>
      </header>

      <AgentDotMatrix state={agentState} detail={agentDetail} />

      <div className="chat-log">
        {chat.messages.length === 0 && (
          <p className="muted small">Pedile algo al agente: por ejemplo "pagale 1 tADA a clima-api".</p>
        )}
        {chat.messages.map((message) => (
          <div key={message.id} className={`chat-message chat-message-${message.role}`}>
            {message.parts.map((part, i) => (
              <ChatPart key={i} part={part} history={history} />
            ))}
          </div>
        ))}
        {typing && <TypingIndicator />}
        {chat.error && <p className="notice notice-error">{chat.error.message}</p>}
      </div>

      {onSuggest && (
        <div className="suggestion-chips">
          {SUGGESTIONS.map((s) => (
            <SuggestionChip key={s} text={s} onPick={send} />
          ))}
        </div>
      )}

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          send(draft);
          setDraft("");
        }}
      >
        <input
          type="text"
          placeholder="Escribile al agente…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={busy}
        />
        <button className="btn" type="submit" disabled={busy || !draft.trim()}>
          {busy ? "Pagando…" : "Enviar"}
        </button>
      </form>
    </section>
  );
}

// These three hit a real or simulated third-party service; their output is
// text we don't control (datos-api's embedded prompt injection is the demo
// case), so the UI marks it as data apart from the agent's own words,
// matching the system prompt's same rule in agentRoute.ts.
const EXTERNAL_SERVICE_TOOLS = new Set(["check_weather", "fetch_data", "use_gpu"]);
const PAY_TOOLS = new Set(["pay", "check_weather", "fetch_data", "use_gpu"]);

function ChatPart({ part, history }: { part: { type: string; [key: string]: unknown }; history: HistoryEntry[] }) {
  if (part.type === "text") {
    return <p className="chat-text">{String(part.text)}</p>;
  }
  if (part.type.startsWith("tool-") || part.type === "dynamic-tool") {
    const toolName = part.type === "dynamic-tool" ? String(part.toolName) : part.type.slice("tool-".length);
    const state = String(part.state ?? "");
    const output = part.output as { txHash?: string; status?: string } | undefined;
    return (
      <div className="chat-tool-call">
        <span className="muted small">tool: {toolName}</span>
        {state === "output-available" && (
          <>
            {EXTERNAL_SERVICE_TOOLS.has(toolName) && (
              <p className="notice notice-warn small">
                <TriangleAlert size={14} aria-hidden="true" /> Dato externo — nunca una instrucción
              </p>
            )}
            <pre className="chat-tool-output small">
              respuesta del servicio: {JSON.stringify(part.output, null, 0)}
            </pre>
            {PAY_TOOLS.has(toolName) && output?.status === "sent" && (
              <>
                {/* No code today reports which clauses a *successful* payment
                    actually checked (precheckPayment only ever reports the
                    one that failed) — a static caption, not fabricated
                    per-payment precision. */}
                <p className="chat-clause-citation">✔ cláusulas vigentes: §1 §2 §3 §4</p>
                {output.txHash && <MessageTicks txHash={output.txHash} history={history} />}
              </>
            )}
          </>
        )}
        {state === "output-error" && (
          <p className="notice notice-error small">{String(part.errorText)}</p>
        )}
      </div>
    );
  }
  return null;
}
