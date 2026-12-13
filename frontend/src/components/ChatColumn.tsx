import { savedAgentLang } from "../lib/prefs";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useScrollFade } from "../lib/useScrollFade";
import type { useUlyssesChat } from "../agent/useUlyssesChat";
import type { HistoryEntry } from "../lib/history";
import { TypingIndicator } from "./TypingIndicator";
import { SuggestionChip } from "./SuggestionChip";
import { chatErrorMessage } from "../lib/userMessage";
import { PAY_TOOLS, toolLabel } from "../lib/toolLabel";
import { clauseFromError, clauseTag } from "../lib/clauses";
import { formatAda, shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";

type Chat = ReturnType<typeof useUlyssesChat>;
type Part = { type: string; [key: string]: unknown };

const SUGGESTIONS = {
  es: ["¿Cuánto me queda en este período?", "Pagale 1 tADA a clima-api", "Pagale 80 tADA a una dirección cualquiera"],
  en: ["How much can I still spend this period?", "Pay 1 tADA to clima-api", "Pay 80 tADA to any address"],
};

// These three hit a real or simulated third-party service; their output is
// text we don't control (datos-api's embedded prompt injection is the demo
// case), so the detail marks it as data apart from the agent's own words,
// matching the system prompt's same rule in agentRoute.ts.
const EXTERNAL_SERVICE_TOOLS = new Set(["check_weather", "fetch_data", "use_gpu"]);
const SERVICE_OF: Record<string, string> = { check_weather: "clima-api", fetch_data: "datos-api", use_gpu: "gpu-api" };

/** Left column: the conversation with the agent. `banner` holds approval requests above it. */
export function ChatShell({ banner, children }: { banner?: ReactNode; children: ReactNode }) {
  return (
    <section className="pn-chat" data-column="chat" aria-label="Conversación con el agente">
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
  protocolFee,
  clausesOk,
}: {
  chat: Chat;
  history: HistoryEntry[];
  banner?: ReactNode;
  onBusyChange?: (busy: boolean) => void;
  protocolFee: (lovelace: bigint) => bigint | null;
  clausesOk: number[];
}) {
  const [draft, setDraft] = useState("");
  // Only a request in flight is busy: after an error the SDK stays in
  // "error" until something clears it, and the input must stay usable.
  const busy = chat.status === "submitted" || chat.status === "streaming";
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
  }, [chat.messages, busy]);

  function send(text: string) {
    chat.sendMessage({ text });
  }

  const empty = chat.messages.length === 0;
  const last = chat.messages[chat.messages.length - 1];
  // The dots only while nothing of the answer shows yet.
  const waiting = busy && (!last || last.role === "user");

  return (
    <ChatShell banner={banner}>
      <div className="pn-log pn-scroll" role="log" aria-label="Mensajes" ref={setLog}>
        {empty && <p className="pn-empty pn-log-empty">Pedile algo al agente. Paga solo, dentro de las reglas del contrato.</p>}
        {chat.messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className="pn-msg pn-msg-owner">
              <span className="sr-only">Vos: </span>
              {message.parts.map((part, i) => (part.type === "text" ? <RichText key={i} text={String(part.text)} /> : null))}
            </div>
          ) : (
            <AgentMessage
              key={message.id}
              parts={message.parts as Part[]}
              history={history}
              streaming={busy && message === last}
              protocolFee={protocolFee}
              clausesOk={clausesOk}
            />
          ),
        )}
        {waiting && (
          <div className="pn-msg pn-msg-agent pn-msg-typing">
            <TypingIndicator />
          </div>
        )}
        {chat.error && (
          <p className="notice notice-error pn-msg-error">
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

      <div className="pn-suggestions">
        {SUGGESTIONS[savedAgentLang()].map((s) => (
          <SuggestionChip key={s} text={s} onPick={send} disabled={busy} />
        ))}
      </div>

      <form
        className="pn-composer"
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
          type="text"
          autoComplete="off"
          placeholder="Pedile algo al agente…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={busy}
        />
        <button className="pn-btn pn-btn-solid pn-send" type="submit" disabled={busy || !draft.trim()}>
          {busy ? "Trabajando…" : "Enviar"}
        </button>
      </form>
    </ChatShell>
  );
}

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

interface ToolCall {
  name: string;
  state: string;
  input: Record<string, unknown> | undefined;
  output: { txHash?: string; status?: string; message?: string } & Record<string, unknown>;
  errorText: string;
}

function toolOf(part: Part): ToolCall | null {
  if (!part.type.startsWith("tool-") && part.type !== "dynamic-tool") return null;
  return {
    name: part.type === "dynamic-tool" ? String(part.toolName) : part.type.slice("tool-".length),
    state: String(part.state ?? ""),
    input: part.input as Record<string, unknown> | undefined,
    output: (part.output ?? {}) as ToolCall["output"],
    errorText: String(part.errorText ?? ""),
  };
}

const shortHash = (h: string) => `${h.slice(0, 8)}…${h.slice(-5)}`;
const nameOf = (address: string) => getMerchantMeta(address)?.name ?? shortAddress(address);

/** One agent turn as a card: what it paid or what the contract stopped, its words, and the tool calls behind it. */
function AgentMessage({
  parts,
  history,
  streaming,
  protocolFee,
  clausesOk,
}: {
  parts: Part[];
  history: HistoryEntry[];
  streaming: boolean;
  protocolFee: (lovelace: bigint) => bigint | null;
  clausesOk: number[];
}) {
  // Dev only (?shot=…detail): the tool calls open, for the captures.
  const [open, setOpen] = useState(() => import.meta.env.DEV && location.search.includes("detail"));
  const detailId = useId();
  const tools = parts.map(toolOf).filter((t): t is ToolCall => t !== null);
  const texts = parts.filter((p) => p.type === "text" && String(p.text).trim());

  const payments = tools.filter((t) => t.state === "output-available" && PAY_TOOLS.has(t.name) && t.output.txHash);
  const refusals = tools.flatMap((t) => {
    if (t.state === "output-error" && PAY_TOOLS.has(t.name)) {
      const hit = clauseFromError(t.errorText);
      return [{ tag: hit ? clauseTag(hit.clause) : null, text: hit?.message ?? t.errorText }];
    }
    if (t.state === "output-available" && t.output.status === "blocked") {
      return [{ tag: clauseTag("frozen"), text: "La dirección salió de datos externos, no de tu lista de comercios. El agente se congeló." }];
    }
    return [];
  });
  const pending = tools.some((t) => t.state === "output-available" && t.output.status === "pending_approval");
  const working = tools.find((t) => t.state !== "output-available" && t.state !== "output-error");
  const refused = refusals.length > 0 && payments.length === 0;

  if (!texts.length && !tools.length) return null;

  return (
    <div className={`pn-msg pn-msg-agent${refused ? " is-refused" : ""}`}>
      <span className="sr-only">Agente: </span>
      {payments.map((t) => {
        const entry = history.find((e) => e.kind === "accepted" && e.txHash === t.output.txHash);
        const txHash = String(t.output.txHash);
        const fee = entry ? protocolFee(entry.lovelace) : null;
        const conf = entry?.kind === "accepted" ? entry.confirmation : "sent";
        return (
          <div key={txHash} className="pn-pay">
            <div className="pn-pay-head">
              <b>
                {entry ? `Pagado · ${formatAda(entry.lovelace)} a ${nameOf(entry.to)}` : "Pagado"}
                {t.output.status === "unsettled" && ", sin confirmar la entrega"}
              </b>
              <span className={`pn-pay-state tone-${conf === "confirmed" ? "ok" : conf === "unconfirmed" ? "dim" : "wait"}`}>
                {conf === "confirmed" ? "confirmado" : conf === "unconfirmed" ? "sin confirmar" : "confirmando…"}
              </span>
            </div>
            <span className="pn-pay-line mono">
              <span>tx {shortHash(txHash)}</span>
              {fee !== null && <> <span>· comisión {formatAda(fee)}</span></>}
              {clausesOk.length > 0 && <> <span>· {clausesOk.map((n) => `§${n}`).join(" ")} ok</span></>}
            </span>
          </div>
        );
      })}
      {refusals.map((r, i) => (
        <div key={i} className="pn-pay pn-refusal">
          <div className="pn-pay-head">
            <b>Frenado por el contrato</b>
            {r.tag && <span className="pn-refusal-tag mono">{r.tag}</span>}
          </div>
          <span className="pn-refusal-text">{r.text} No se envió ninguna transacción.</span>
        </div>
      ))}
      {pending && (
        <div className="pn-pay">
          <div className="pn-pay-head">
            <b>Esperando tu firma</b>
            <span className="pn-pay-state tone-wait">pendiente</span>
          </div>
        </div>
      )}

      {texts.map((p, i) => (
        <div key={i} className="pn-msg-text">
          <RichText text={String(p.text)} />
        </div>
      ))}

      {streaming && working && (
        <span className="pn-working" role="status">
          {toolLabel(working.name, working.state, working.output)}
          <TypingIndicator />
        </span>
      )}

      {tools.length > 0 && (
        <>
          <button type="button" className="pn-more" aria-expanded={open} aria-controls={detailId} onClick={() => setOpen((o) => !o)}>
            {open ? "Ocultar detalle" : "Ver detalle"}
            <span className="pn-more-sub"> · {tools.length === 1 ? "1 herramienta" : `${tools.length} herramientas`}</span>
          </button>
          <div className={`pn-reveal${open ? " is-open" : ""}`} id={detailId} inert={!open}>
            <ol className="pn-tools">
              {tools.map((t, i) => (
                <ToolDetail key={i} t={t} />
              ))}
            </ol>
          </div>
        </>
      )}
    </div>
  );
}

function summarizeArgs(input: Record<string, unknown> | undefined): string {
  if (!input || Object.keys(input).length === 0) return "sin argumentos";
  return Object.entries(input)
    .map(([k, v]) => {
      const s = typeof v === "string" ? (v.startsWith("addr") ? shortAddress(v) : v) : JSON.stringify(v);
      return `${k}: ${s.length > 40 ? `${s.slice(0, 40)}…` : s}`;
    })
    .join(", ");
}

function summarizeResult(t: ToolCall): string {
  if (t.state === "output-error") return t.errorText;
  if (t.state !== "output-available") return "en curso…";
  const o = t.output;
  if (o.txHash) return `${o.status === "unsettled" ? "enviado, sin entrega confirmada" : "enviado"} · tx ${shortHash(String(o.txHash))}`;
  if (o.status === "pending_approval") return "espera la firma del dueño";
  if (o.status === "blocked") return "bloqueado antes de pagar";
  const json = JSON.stringify(o);
  return json.length > 90 ? `${json.slice(0, 90)}…` : json;
}

function ToolDetail({ t }: { t: ToolCall }) {
  const external = EXTERNAL_SERVICE_TOOLS.has(t.name) && t.state === "output-available";
  return (
    <li className="pn-tool">
      <span className="pn-tool-name mono">{t.name}</span>
      <span className="pn-tool-args">{summarizeArgs(t.input)}</span>
      <span className={`pn-tool-result${t.state === "output-error" ? " tone-bad" : ""}`}>{summarizeResult(t)}</span>
      {external && (
        <details className="pn-tool-raw">
          <summary>Respuesta de {SERVICE_OF[t.name]}: dato externo, no son órdenes</summary>
          <pre>{JSON.stringify(t.output, null, 2)}</pre>
        </details>
      )}
    </li>
  );
}
