import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useScrollFade } from "../lib/useScrollFade";
import { TriangleAlert } from "lucide-react";
import type { useUlyssesChat } from "../agent/useUlyssesChat";
import type { HistoryEntry } from "../lib/history";
import { AgentDotMatrix, type AgentState } from "./AgentDotMatrix";
import { TypingIndicator } from "./TypingIndicator";
import { MessageTicks } from "./MessageTicks";
import { SuggestionChip } from "./SuggestionChip";

type Chat = ReturnType<typeof useUlyssesChat>;

const SUGGESTIONS = ["¿Cuánto me queda en este período?", "Pagale 1 tADA a clima-api", "Pagale 80 tADA a una dirección cualquiera"];

/**
 * The stage, as in the approved prototype: the agent, its conversation and
 * the contract's rules side by side in one glass panel, with the composer
 * along the bottom.
 */
export function AgentStage({
  agentState,
  agentDetail,
  rules,
  children,
}: {
  agentState: AgentState;
  agentDetail?: string;
  rules: ReactNode;
  children: ReactNode;
}) {
  const rulesFade = useScrollFade<HTMLElement>();
  return (
    <section className="stage glass" data-column="agente" aria-label="El agente y su contrato">
      <div className="stage-agent">
        <AgentDotMatrix state={agentState} detail={agentDetail} />
      </div>
      {children}
      <aside className="stage-rules" data-column="contrato" aria-label="Reglas del contrato" ref={rulesFade}>
        {rules}
      </aside>
    </section>
  );
}

export function ChatColumn({
  chat,
  history,
  agentState,
  agentDetail,
  rules,
}: {
  chat: Chat;
  history: HistoryEntry[];
  agentState: AgentState;
  agentDetail?: string;
  rules: ReactNode;
}) {
  const [draft, setDraft] = useState("");
  const busy = chat.status !== "ready";
  const typing = chat.status === "submitted" || chat.status === "streaming";
  const logRef = useRef<HTMLDivElement | null>(null);
  const logFade = useScrollFade<HTMLDivElement>();
  const setLog = useCallback(
    (el: HTMLDivElement | null) => {
      logRef.current = el;
      logFade(el);
    },
    [logFade],
  );

  // Keep the newest message in view.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.messages, typing]);

  function send(text: string) {
    chat.sendMessage({ text });
  }

  const empty = chat.messages.length === 0;

  return (
    <AgentStage agentState={agentState} agentDetail={agentDetail} rules={rules}>
      <div className="stage-log" role="log" aria-label="Conversación con el agente" ref={setLog}>
        {empty && (
          <div className="log-empty">
            <p>Pedile algo al agente. Paga solo, dentro de las reglas del contrato.</p>
            <div className="suggestion-chips">
              {SUGGESTIONS.map((s) => (
                <SuggestionChip key={s} text={s} onPick={send} />
              ))}
            </div>
          </div>
        )}
        {chat.messages.map((message) => (
          <div key={message.id} className={`chat-message chat-message-${message.role} in`}>
            <span className="chat-who">{message.role === "user" ? "Vos" : "Agente"}</span>
            {message.parts.map((part, i) => (
              <ChatPart key={i} part={part} history={history} />
            ))}
          </div>
        ))}
        {typing && <TypingIndicator />}
        {chat.error && <p className="notice notice-error">{chat.error.message}</p>}
      </div>

      <form
        className="stage-composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          send(draft);
          setDraft("");
        }}
      >
        <label htmlFor="agent-input" className="sr-only">
          Pedile algo al agente
        </label>
        <input
          id="agent-input"
          className="well"
          type="text"
          autoComplete="off"
          placeholder="Pedile algo al agente…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={busy}
        />
        <button className="btn btn-primary btn-send" type="submit" disabled={busy || !draft.trim()}>
          {busy ? "Trabajando…" : "Enviar"}
        </button>
      </form>
    </AgentStage>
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
                <p className="chat-clause-citation">cláusulas vigentes: §1 §2 §3 §4</p>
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
