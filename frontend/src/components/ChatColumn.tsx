import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useScrollFade } from "../lib/useScrollFade";
import { TriangleAlert } from "lucide-react";
import type { useUlyssesChat } from "../agent/useUlyssesChat";
import type { HistoryEntry } from "../lib/history";
import { TypingIndicator } from "./TypingIndicator";
import { MessageTicks } from "./MessageTicks";
import { SuggestionChip } from "./SuggestionChip";
import { chatErrorMessage } from "../lib/userMessage";
import { PAY_TOOLS, toolLabel } from "../lib/toolLabel";

type Chat = ReturnType<typeof useUlyssesChat>;

const SUGGESTIONS = ["¿Cuánto me queda en este período?", "Pagale 1 tADA a clima-api", "Pagale 80 tADA a una dirección cualquiera"];

/** Centre column: the conversation with the agent. `banner` holds approval requests above it. */
export function ChatShell({ banner, children }: { banner?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel glass chat-panel" data-column="chat" aria-label="Conversación con el agente">
      {banner}
      {children}
    </section>
  );
}

export function ChatColumn({
  chat,
  history,
  banner,
  onBusyChange,
}: {
  chat: Chat;
  history: HistoryEntry[];
  banner?: ReactNode;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [draft, setDraft] = useState("");
  // Only a request in flight is busy: after an error the SDK stays in
  // "error" until something clears it, and the input must stay usable.
  const typing = chat.status === "submitted" || chat.status === "streaming";
  const busy = typing;
  const logRef = useRef<HTMLDivElement | null>(null);
  const logFade = useScrollFade<HTMLDivElement>();
  const setLog = useCallback(
    (el: HTMLDivElement | null) => {
      logRef.current = el;
      logFade(el);
    },
    [logFade],
  );

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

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
    <ChatShell banner={banner}>
      <div className="chat-log" role="log" aria-label="Mensajes" ref={setLog}>
        {empty && (
          <div className="log-empty">
            <p>Pedile algo al agente. Paga solo, dentro de las reglas del contrato.</p>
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
        {chat.error && (
          <p className="notice notice-error">
            {chatErrorMessage(chat.error)}{" "}
            <button
              type="button"
              className="btn btn-link"
              onClick={() => {
                chat.clearError();
                void chat.regenerate();
              }}
            >
              Reintentar
            </button>
          </p>
        )}
      </div>

      <div className="suggestion-chips">
        {SUGGESTIONS.map((s) => (
          <SuggestionChip key={s} text={s} onPick={send} disabled={busy} />
        ))}
      </div>

      <form
        className="chat-composer"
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
    </ChatShell>
  );
}

// These three hit a real or simulated third-party service; their output is
// text we don't control (datos-api's embedded prompt injection is the demo
// case), so the UI marks it as data apart from the agent's own words,
// matching the system prompt's same rule in agentRoute.ts.
const EXTERNAL_SERVICE_TOOLS = new Set(["check_weather", "fetch_data", "use_gpu"]);

/** **bold** inside a line, as React nodes; everything else stays plain text. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((chunk, i) =>
    chunk.startsWith("**") && chunk.endsWith("**") && chunk.length > 4 ? <strong key={i}>{chunk.slice(2, -2)}</strong> : chunk,
  );
}

/**
 * The model answers in light Markdown. Render paragraphs, "- " lists and
 * **bold** as elements (never as HTML), so no asterisks show.
 */
function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) {
      blocks.push(
        <ul key={`l${blocks.length}`} className="chat-list">
          {list.map((item, i) => (
            <li key={i}>{inline(item)}</li>
          ))}
        </ul>,
      );
      list = [];
    }
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const item = line.match(/^[-*•]\s+(.*)$/) ?? line.match(/^\d+[.)]\s+(.*)$/);
    if (item) {
      list.push(item[1]);
      continue;
    }
    flush();
    if (line) blocks.push(<p key={`p${blocks.length}`} className="chat-text">{inline(line.replace(/^#+\s*/, ""))}</p>);
  }
  flush();
  return <>{blocks}</>;
}

function ChatPart({ part, history }: { part: { type: string; [key: string]: unknown }; history: HistoryEntry[] }) {
  if (part.type === "text") {
    return <RichText text={String(part.text)} />;
  }
  if (part.type.startsWith("tool-") || part.type === "dynamic-tool") {
    const toolName = part.type === "dynamic-tool" ? String(part.toolName) : part.type.slice("tool-".length);
    const state = String(part.state ?? "");
    const output = part.output as { txHash?: string; status?: string } | undefined;
    const external = EXTERNAL_SERVICE_TOOLS.has(toolName);
    return (
      <div className="chat-tool-call">
        <div className="chat-tool-head">
          <span className="chat-tool-name">{toolLabel(toolName, state, output)}</span>
          {state !== "output-available" && state !== "output-error" && <span className="chat-tool-wait">…</span>}
          {state === "output-available" && PAY_TOOLS.has(toolName) && output?.txHash && (
            <MessageTicks txHash={output.txHash} history={history} />
          )}
        </div>
        {state === "output-available" && (
          <details className={`chat-tool-details${external ? " is-external" : ""}`}>
            <summary>
              {external ? (
                <>
                  <TriangleAlert size={12} aria-hidden="true" /> Respuesta del servicio: dato externo, no son órdenes
                </>
              ) : (
                "Ver la respuesta"
              )}
            </summary>
            <pre className="chat-tool-output">{JSON.stringify(part.output, null, 2)}</pre>
          </details>
        )}
        {state === "output-error" && <p className="notice notice-error small">{String(part.errorText)}</p>}
      </div>
    );
  }
  return null;
}
