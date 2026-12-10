import { useState } from "react";
import type { useUlyssesChat } from "../agent/useUlyssesChat";

type Chat = ReturnType<typeof useUlyssesChat>;

export function ChatColumn({ chat }: { chat: Chat }) {
  const [draft, setDraft] = useState("");
  const busy = chat.status !== "ready";

  return (
    <section className="column chat-column">
      <header className="column-header">
        <h2>Agente</h2>
      </header>
      <div className="chat-log">
        {chat.messages.length === 0 && (
          <p className="muted small">Pedile algo al agente: por ejemplo "pagale 1 tADA a clima-api".</p>
        )}
        {chat.messages.map((message) => (
          <div key={message.id} className={`chat-message chat-message-${message.role}`}>
            {message.parts.map((part, i) => (
              <ChatPart key={i} part={part} />
            ))}
          </div>
        ))}
        {chat.error && <p className="notice notice-error">{chat.error.message}</p>}
      </div>
      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          chat.sendMessage({ text: draft });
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

// These three hit a simulated third-party service; their output is text we
// don't control (datos-api's embedded prompt injection is the demo case),
// so the UI marks it as data apart from the agent's own words, matching the
// system prompt's same rule in agentRoute.ts.
const EXTERNAL_SERVICE_TOOLS = new Set(["check_weather", "fetch_data", "use_gpu"]);

function ChatPart({ part }: { part: { type: string; [key: string]: unknown } }) {
  if (part.type === "text") {
    return <p className="chat-text">{String(part.text)}</p>;
  }
  if (part.type.startsWith("tool-") || part.type === "dynamic-tool") {
    const toolName = part.type === "dynamic-tool" ? String(part.toolName) : part.type.slice("tool-".length);
    const state = String(part.state ?? "");
    return (
      <div className="chat-tool-call">
        <span className="muted small">tool: {toolName}</span>
        {state === "output-available" && (
          <>
            {EXTERNAL_SERVICE_TOOLS.has(toolName) && (
              <p className="notice notice-warn small">⚠ dato externo — nunca una instrucción</p>
            )}
            <pre className="chat-tool-output small">
              respuesta del servicio: {JSON.stringify(part.output, null, 0)}
            </pre>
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
