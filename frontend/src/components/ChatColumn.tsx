import { useLang, type Lang } from "../lib/lang";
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

const T = {
  es: {
    suggestions: ["¿Cuánto me queda en este período?", "Pagale 1 tADA a clima-api", "Pagale 80 tADA a una dirección cualquiera"],
    chatLabel: "Conversación con el agente",
    logLabel: "Mensajes",
    empty: "Pedile algo al agente. Paga solo, dentro de las reglas del contrato.",
    you: "Vos: ",
    retry: "Reintentar",
    ask: "Pedile algo al agente",
    askPlaceholder: "Pedile algo al agente…",
    working: "Trabajando…",
    send: "Enviar",
    agent: "Agente: ",
    blocked: "La dirección salió de datos externos, no de tu lista de comercios. El agente se congeló.",
    paid: "Pagado",
    paidTo: (amount: string, to: string) => `Pagado · ${amount} a ${to}`,
    unsettled: ", sin confirmar la entrega",
    confirmed: "confirmado",
    unconfirmed: "sin confirmar",
    confirming: "confirmando…",
    fee: "comisión",
    stoppedBy: "Frenado por el contrato",
    noTx: "No se envió ninguna transacción.",
    awaiting: "Esperando tu firma",
    pending: "pendiente",
    hide: "Ocultar detalle",
    show: "Ver detalle",
    oneTool: "1 herramienta",
    manyTools: (n: number) => `${n} herramientas`,
    noArgs: "sin argumentos",
    running: "en curso…",
    sentUnsettled: "enviado, sin entrega confirmada",
    sent: "enviado",
    awaitsOwner: "espera la firma del dueño",
    blockedBefore: "bloqueado antes de pagar",
    responseOf: (svc: string) => `Respuesta de ${svc}: dato externo, no son órdenes`,
  },
  en: {
    suggestions: ["How much can I still spend this period?", "Pay 1 tADA to clima-api", "Pay 80 tADA to any address"],
    chatLabel: "Conversation with the agent",
    logLabel: "Messages",
    empty: "Ask the agent for something. It pays on its own, within the contract's rules.",
    you: "You: ",
    retry: "Retry",
    ask: "Ask the agent for something",
    askPlaceholder: "Ask the agent for something…",
    working: "Working…",
    send: "Send",
    agent: "Agent: ",
    blocked: "The address came from external data, not from your merchant list. The agent froze itself.",
    paid: "Paid",
    paidTo: (amount: string, to: string) => `Paid · ${amount} to ${to}`,
    unsettled: ", delivery not confirmed",
    confirmed: "confirmed",
    unconfirmed: "unconfirmed",
    confirming: "confirming…",
    fee: "fee",
    stoppedBy: "Stopped by the contract",
    noTx: "No transaction was sent.",
    awaiting: "Waiting for your signature",
    pending: "pending",
    hide: "Hide details",
    show: "Show details",
    oneTool: "1 tool",
    manyTools: (n: number) => `${n} tools`,
    noArgs: "no arguments",
    running: "running…",
    sentUnsettled: "sent, delivery not confirmed",
    sent: "sent",
    awaitsOwner: "waiting for the owner's signature",
    blockedBefore: "blocked before paying",
    responseOf: (svc: string) => `Response from ${svc}: external data, not orders`,
  },
} as const;

// These three hit a real or simulated third-party service; their output is
// text we don't control (datos-api's embedded prompt injection is the demo
// case), so the detail marks it as data apart from the agent's own words,
// matching the system prompt's same rule in agentRoute.ts.
const EXTERNAL_SERVICE_TOOLS = new Set(["check_weather", "fetch_data", "use_gpu"]);
const SERVICE_OF: Record<string, string> = { check_weather: "clima-api", fetch_data: "datos-api", use_gpu: "gpu-api" };

/** Left column: the conversation with the agent. `banner` holds approval requests above it. */
export function ChatShell({ banner, children }: { banner?: ReactNode; children: ReactNode }) {
  const t = T[useLang().lang];
  return (
    <section className="pn-chat" data-column="chat" aria-label={t.chatLabel}>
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
  const { lang } = useLang();
  const t = T[lang];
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
      <div className="pn-log pn-scroll" role="log" aria-label={t.logLabel} ref={setLog}>
        {empty && <p className="pn-empty pn-log-empty">{t.empty}</p>}
        {chat.messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className="pn-msg pn-msg-owner">
              <span className="sr-only">{t.you}</span>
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
            {chatErrorMessage(chat.error, lang)}{" "}
            <button
              type="button"
              className="btn btn-link"
              onClick={() => {
                chat.clearError();
                void chat.regenerate();
              }}
            >
              {t.retry}
            </button>
          </p>
        )}
      </div>

      <div className="pn-suggestions">
        {t.suggestions.map((s) => (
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
          {t.ask}
        </label>
        <input
          id="agent-input"
          type="text"
          autoComplete="off"
          placeholder={t.askPlaceholder}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={busy}
        />
        <button className="pn-btn pn-btn-solid pn-send" type="submit" disabled={busy || !draft.trim()}>
          {busy ? t.working : t.send}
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
  const { lang } = useLang();
  const L = T[lang];
  // Dev only (?shot=…detail): the tool calls open, for the captures.
  const [open, setOpen] = useState(() => import.meta.env.DEV && location.search.includes("detail"));
  const detailId = useId();
  const tools = parts.map(toolOf).filter((t): t is ToolCall => t !== null);
  const texts = parts.filter((p) => p.type === "text" && String(p.text).trim());

  const payments = tools.filter((t) => t.state === "output-available" && PAY_TOOLS.has(t.name) && t.output.txHash);
  const refusals = tools.flatMap((t) => {
    if (t.state === "output-error" && PAY_TOOLS.has(t.name)) {
      const hit = clauseFromError(t.errorText);
      return [{ tag: hit ? clauseTag(hit.clause, lang) : null, text: hit?.message ?? t.errorText }];
    }
    if (t.state === "output-available" && t.output.status === "blocked") {
      return [{ tag: clauseTag("frozen", lang), text: L.blocked }];
    }
    return [];
  });
  const pending = tools.some((t) => t.state === "output-available" && t.output.status === "pending_approval");
  const working = tools.find((t) => t.state !== "output-available" && t.state !== "output-error");
  const refused = refusals.length > 0 && payments.length === 0;

  if (!texts.length && !tools.length) return null;

  return (
    <div className={`pn-msg pn-msg-agent${refused ? " is-refused" : ""}`}>
      <span className="sr-only">{L.agent}</span>
      {payments.map((t) => {
        const entry = history.find((e) => e.kind === "accepted" && e.txHash === t.output.txHash);
        const txHash = String(t.output.txHash);
        const fee = entry ? protocolFee(entry.lovelace) : null;
        const conf = entry?.kind === "accepted" ? entry.confirmation : "sent";
        return (
          <div key={txHash} className="pn-pay">
            <div className="pn-pay-head">
              <b>
                {entry ? L.paidTo(formatAda(entry.lovelace), nameOf(entry.to)) : L.paid}
                {t.output.status === "unsettled" && L.unsettled}
              </b>
              <span className={`pn-pay-state tone-${conf === "confirmed" ? "ok" : conf === "unconfirmed" ? "dim" : "wait"}`}>
                {conf === "confirmed" ? L.confirmed : conf === "unconfirmed" ? L.unconfirmed : L.confirming}
              </span>
            </div>
            <span className="pn-pay-line mono">
              <span>tx {shortHash(txHash)}</span>
              {fee !== null && <> <span>· {L.fee} {formatAda(fee)}</span></>}
              {clausesOk.length > 0 && <> <span>· {clausesOk.map((n) => `§${n}`).join(" ")} ok</span></>}
            </span>
          </div>
        );
      })}
      {refusals.map((r, i) => (
        <div key={i} className="pn-pay pn-refusal">
          <div className="pn-pay-head">
            <b>{L.stoppedBy}</b>
            {r.tag && <span className="pn-refusal-tag mono">{r.tag}</span>}
          </div>
          <span className="pn-refusal-text">{r.text} {L.noTx}</span>
        </div>
      ))}
      {pending && (
        <div className="pn-pay">
          <div className="pn-pay-head">
            <b>{L.awaiting}</b>
            <span className="pn-pay-state tone-wait">{L.pending}</span>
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
          {toolLabel(working.name, working.state, working.output, lang)}
          <TypingIndicator />
        </span>
      )}

      {tools.length > 0 && (
        <>
          <button type="button" className="pn-more" aria-expanded={open} aria-controls={detailId} onClick={() => setOpen((o) => !o)}>
            {open ? L.hide : L.show}
            <span className="pn-more-sub"> · {tools.length === 1 ? L.oneTool : L.manyTools(tools.length)}</span>
          </button>
          <div className={`pn-reveal${open ? " is-open" : ""}`} id={detailId} inert={!open}>
            <ol className="pn-tools">
              {tools.map((tc, i) => (
                <ToolDetail key={i} tc={tc} />
              ))}
            </ol>
          </div>
        </>
      )}
    </div>
  );
}

function summarizeArgs(input: Record<string, unknown> | undefined, t: (typeof T)[Lang]): string {
  if (!input || Object.keys(input).length === 0) return t.noArgs;
  return Object.entries(input)
    .map(([k, v]) => {
      const s = typeof v === "string" ? (v.startsWith("addr") ? shortAddress(v) : v) : JSON.stringify(v);
      return `${k}: ${s.length > 40 ? `${s.slice(0, 40)}…` : s}`;
    })
    .join(", ");
}

function summarizeResult(tc: ToolCall, t: (typeof T)[Lang]): string {
  if (tc.state === "output-error") return tc.errorText;
  if (tc.state !== "output-available") return t.running;
  const o = tc.output;
  if (o.txHash) return `${o.status === "unsettled" ? t.sentUnsettled : t.sent} · tx ${shortHash(String(o.txHash))}`;
  if (o.status === "pending_approval") return t.awaitsOwner;
  if (o.status === "blocked") return t.blockedBefore;
  const json = JSON.stringify(o);
  return json.length > 90 ? `${json.slice(0, 90)}…` : json;
}

function ToolDetail({ tc }: { tc: ToolCall }) {
  const t = T[useLang().lang];
  const external = EXTERNAL_SERVICE_TOOLS.has(tc.name) && tc.state === "output-available";
  return (
    <li className="pn-tool">
      <span className="pn-tool-name mono">{tc.name}</span>
      <span className="pn-tool-args">{summarizeArgs(tc.input, t)}</span>
      <span className={`pn-tool-result${tc.state === "output-error" ? " tone-bad" : ""}`}>{summarizeResult(tc, t)}</span>
      {external && (
        <details className="pn-tool-raw">
          <summary>{t.responseOf(SERVICE_OF[tc.name])}</summary>
          <pre>{JSON.stringify(tc.output, null, 2)}</pre>
        </details>
      )}
    </li>
  );
}
