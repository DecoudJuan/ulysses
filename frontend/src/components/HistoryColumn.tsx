import { useEffect, useId, useMemo, useRef, useState } from "react";
import { listboxKey } from "../lib/listboxKey";
import { ChevronDown, Search } from "lucide-react";
import type { HistoryEntry } from "../lib/history";
import { clauseTag } from "../lib/clauses";
import { formatAda, shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";
import { useScrollFade } from "../lib/useScrollFade";
import { CopyButton } from "./panel/CopyButton";
import { useLang, type Lang } from "../lib/lang";

const T = {
  es: {
    locale: "es-AR",
    accepted: "aceptado",
    unconfirmed: "sin confirmar",
    sent: "enviado, esperando la red",
    stoppedChain: "frenado por la cadena",
    stopped: "frenado",
    byYou: "rechazado por vos",
    today: "Hoy",
    yesterday: "Ayer",
    searchLabel: "Buscar en el historial",
    searchPlaceholder: "Buscar comercio, monto o transacción",
    status: "Estado",
    allStatuses: "Todos los estados",
    optAccepted: "Aceptados",
    optRejected: "No salieron",
    merchant: "Comercio",
    allMerchants: "Todos los comercios",
    emptyAll: "Todavía no hubo operaciones. Pedile algo al agente.",
    emptyFilter: "Nada coincide con la búsqueda.",
    detail: "Detalle",
    tx: "Transacción",
    copyTx: "Copiar la transacción",
    to: "Destino",
    copyTo: "Copiar la dirección de destino",
    netFee: "Comisión de red",
    noData: "sin dato",
    reading: "leyendo…",
    ulyssesFee: "Comisión Ulysses",
    block: "Bloque",
    clause: "Cláusula",
    reason: "Motivo",
    noneSent: "No se envió ninguna.",
    ownerRejected: "Lo rechazaste vos. No se envió nada.",
    scan: "Ver en Cardanoscan",
  },
  en: {
    locale: "en-US",
    accepted: "accepted",
    unconfirmed: "unconfirmed",
    sent: "sent, waiting for the network",
    stoppedChain: "stopped by the chain",
    stopped: "stopped",
    byYou: "rejected by you",
    today: "Today",
    yesterday: "Yesterday",
    searchLabel: "Search the history",
    searchPlaceholder: "Search merchant, amount or transaction",
    status: "Status",
    allStatuses: "All statuses",
    optAccepted: "Accepted",
    optRejected: "Not sent",
    merchant: "Merchant",
    allMerchants: "All merchants",
    emptyAll: "No operations yet. Ask the agent for something.",
    emptyFilter: "Nothing matches the search.",
    detail: "Details",
    tx: "Transaction",
    copyTx: "Copy the transaction",
    to: "Recipient",
    copyTo: "Copy the recipient address",
    netFee: "Network fee",
    noData: "no data",
    reading: "reading…",
    ulyssesFee: "Ulysses fee",
    block: "Block",
    clause: "Clause",
    reason: "Reason",
    noneSent: "None was sent.",
    ownerRejected: "You rejected it. Nothing was sent.",
    scan: "View on Cardanoscan",
  },
} as const;

const CARDANOSCAN_PREPROD_TX = "https://preprod.cardanoscan.io/transaction/";

type Filter = "all" | "accepted" | "rejected";

function who(entry: HistoryEntry): string {
  return getMerchantMeta(entry.to)?.name ?? shortAddress(entry.to);
}

function statusOf(entry: HistoryEntry, lang: Lang): { text: string; tone: "ok" | "wait" | "bad" | "dim" } {
  const t = T[lang];
  if (entry.kind === "accepted") {
    if (entry.confirmation === "confirmed") return { text: t.accepted, tone: "ok" };
    if (entry.confirmation === "unconfirmed") return { text: t.unconfirmed, tone: "dim" };
    return { text: t.sent, tone: "wait" };
  }
  if (entry.kind === "rejected") {
    const tag = clauseTag(entry.clause, lang);
    return { text: tag.startsWith("§") ? `${t.stopped} ${tag.split(" ")[0]}` : t.stoppedChain, tone: "bad" };
  }
  return { text: t.byYou, tone: "bad" };
}

function dayLabel(at: number, lang: Lang): string {
  const d = new Date(at);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, today)) return T[lang].today;
  if (same(d, yesterday)) return T[lang].yesterday;
  return d.toLocaleDateString(T[lang].locale, { weekday: "short", day: "numeric", month: "short" });
}

const shortHash = (h: string) => (h.length > 18 ? `${h.slice(0, 8)}…${h.slice(-7)}` : h);

/** Network fee and block of a transaction, from Koios tx_info through the chain proxy. Read once, when a row opens. */
const txInfoCache = new Map<string, { fee: bigint | null; block: number | null }>();
function useTxInfo(txHash: string | null) {
  const [info, setInfo] = useState(() => (txHash ? (txInfoCache.get(txHash) ?? null) : null));
  useEffect(() => {
    if (!txHash || txInfoCache.has(txHash)) return;
    let cancelled = false;
    fetch(`${location.origin}/api/chain/tx_info`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ _tx_hashes: [txHash] }),
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: { fee?: string; block_height?: number | null }[]) => {
        const row = rows?.[0];
        const value = { fee: row?.fee ? BigInt(row.fee) : null, block: row?.block_height ?? null };
        if (row) txInfoCache.set(txHash, value);
        if (!cancelled) setInfo(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [txHash]);
  return info;
}

/** Historial tab of the side panel: every attempt, newest first, by day, with search and filters. Rows open for the details. */
export function HistoryTab({
  entries,
  loading,
  merchantNames = [],
  protocolFee,
}: {
  entries: HistoryEntry[];
  loading?: boolean;
  /** The wallet's merchants by name: the filter offers them before any payment. */
  merchantNames?: string[];
  /** The §7 fee for an amount, or null when this deployment has none. */
  protocolFee: (lovelace: bigint) => bigint | null;
  /** The clauses a payment goes through ("§1 §2 … ok"). */
}) {
  const { lang } = useLang();
  const t = T[lang];
  const [filter, setFilter] = useState<Filter>("all");
  const [merchant, setMerchant] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  // Dev only (?shot=…row): the newest row open, for the captures.
  const devOpened = useRef(false);
  useEffect(() => {
    if (!import.meta.env.DEV || devOpened.current || !location.search.includes("row") || entries.length === 0) return;
    devOpened.current = true;
    setOpen([...entries].sort((a, b) => b.at - a.at)[0].id);
  }, [entries]);
  const scrollFade = useScrollFade<HTMLDivElement>();
  const seen = useRef<Set<string>>(new Set());
  const fresh = entries.filter((e) => !seen.current.has(e.id)).map((e) => e.id);
  useEffect(() => {
    for (const id of fresh) seen.current.add(id);
  });

  const merchants = useMemo(() => [...new Set([...merchantNames, ...entries.map(who)])].sort(), [entries, merchantNames]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...entries]
      .sort((a, b) => b.at - a.at)
      .filter((e) => (filter === "accepted" ? e.kind === "accepted" : filter === "rejected" ? e.kind !== "accepted" : true))
      .filter((e) => (merchant ? who(e) === merchant : true))
      .filter((e) => {
        if (!q) return true;
        const hay = [who(e), e.to, formatAda(e.lovelace), e.kind === "accepted" ? e.txHash : "", e.kind === "rejected" ? e.message : ""]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
  }, [entries, filter, merchant, query]);

  const days = useMemo(() => {
    const out: { label: string; total: bigint; items: HistoryEntry[] }[] = [];
    for (const e of filtered) {
      const label = dayLabel(e.at, lang);
      let day = out.find((d) => d.label === label);
      if (!day) out.push((day = { label, total: 0n, items: [] }));
      day.items.push(e);
      if (e.kind === "accepted") day.total += e.lovelace;
    }
    return out;
  }, [filtered, lang]);

  return (
    <div className="pn-history">
      <div className="pn-search">
        <Search size={14} strokeWidth={1.8} aria-hidden="true" />
        <label htmlFor="history-q" className="sr-only">
          {t.searchLabel}
        </label>
        <input
          id="history-q"
          type="search"
          placeholder={t.searchPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="pn-filters">
        <FilterDropdown
          label={t.status}
          allLabel={t.allStatuses}
          options={[
            { value: "accepted", label: t.optAccepted },
            // Frenados por el contrato y rechazados por vos: los que no salieron.
            { value: "rejected", label: t.optRejected },
          ]}
          value={filter === "all" ? "" : filter}
          onChange={(v) => setFilter((v || "all") as Filter)}
        />
        {merchants.length > 0 && (
          <FilterDropdown
            label={t.merchant}
            allLabel={t.allMerchants}
            options={merchants.map((m) => ({ value: m, label: m }))}
            value={merchant}
            onChange={setMerchant}
          />
        )}
      </div>

      <div className="pn-scroll pn-history-scroll" ref={scrollFade}>
        {loading ? (
          <div className="pn-skeletons" aria-busy="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : days.length === 0 ? (
          <p className="pn-empty">{entries.length === 0 ? t.emptyAll : t.emptyFilter}</p>
        ) : (
          days.map((day) => (
            <section key={day.label} className="pn-day" aria-label={day.label}>
              <div className="pn-day-head">
                <span>{day.label}</span>
                {day.total > 0n && <span className="num">{formatAda(day.total)}</span>}
              </div>
              <ul>
                {day.items.map((e) => (
                  <HistoryRow
                    key={e.id}
                    entry={e}
                    isNew={fresh.includes(e.id)}
                    open={open === e.id}
                    onToggle={() => setOpen((o) => (o === e.id ? null : e.id))}
                    protocolFee={protocolFee}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

function HistoryRow({
  entry,
  isNew,
  open,
  onToggle,
  protocolFee,
}: {
  entry: HistoryEntry;
  isNew: boolean;
  open: boolean;
  onToggle: () => void;
  protocolFee: (lovelace: bigint) => bigint | null;
}) {
  const { lang } = useLang();
  const t = T[lang];
  const s = statusOf(entry, lang);
  const id = useId();
  const accepted = entry.kind === "accepted" ? entry : null;
  const info = useTxInfo(open && accepted ? accepted.txHash : null);
  const fee = accepted ? protocolFee(entry.lovelace) : null;
  const name = getMerchantMeta(entry.to)?.name;

  return (
    <li className={`pn-row${open ? " is-open" : ""}${isNew ? " row-enter" : ""}`} data-history-row={entry.id}>
      <button type="button" className="pn-row-head" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="pn-row-time num">
          {new Date(entry.at).toLocaleTimeString(t.locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}
        </span>
        <span className="pn-row-main">
          <span className={`pn-row-who${name ? "" : " mono"}`}>{who(entry)}</span>
          <span className={`pn-row-status tone-${s.tone}`}>{s.text}</span>
        </span>
        <span className="pn-row-amount num">{formatAda(entry.lovelace)}</span>
      </button>
      <div className="pn-row-more" id={id} role="region" aria-label={`${t.detail}: ${who(entry)}, ${formatAda(entry.lovelace)}`} inert={!open}>
        <div className="pn-row-more-inner">
          <dl className="pn-facts">
            {accepted && (
              <>
                <dt>{t.tx}</dt>
                <dd>
                  <span className="mono" title={accepted.txHash}>
                    {shortHash(accepted.txHash)}
                  </span>
                  <CopyButton value={accepted.txHash} label={t.copyTx} />
                </dd>
              </>
            )}
            <dt>{t.to}</dt>
            <dd>
              <span className="mono" title={entry.to}>
                {shortAddress(entry.to)}
              </span>
              <CopyButton value={entry.to} label={t.copyTo} />
            </dd>
            {accepted && (
              <>
                <dt>{t.netFee}</dt>
                <dd className="mono">{info?.fee != null ? formatAda(info.fee) : info ? t.noData : t.reading}</dd>
                {fee !== null && (
                  <>
                    <dt>{t.ulyssesFee}</dt>
                    <dd className="mono">{formatAda(fee)} (§7)</dd>
                  </>
                )}
                {info?.block != null && (
                  <>
                    <dt>{t.block}</dt>
                    <dd className="mono">{info.block.toLocaleString(t.locale)}</dd>
                  </>
                )}
              </>
            )}
            {entry.kind === "rejected" && (
              <>
                <dt>{t.clause}</dt>
                <dd className="mono tone-bad">{clauseTag(entry.clause, lang)}</dd>
                <dt>{t.reason}</dt>
                <dd>{entry.message}</dd>
                <dt>{t.tx}</dt>
                <dd>{t.noneSent}</dd>
              </>
            )}
            {entry.kind === "rejected-by-owner" && (
              <>
                <dt>{t.reason}</dt>
                <dd>{t.ownerRejected}</dd>
              </>
            )}
          </dl>
          {accepted && (
            <a className="pn-link" href={`${CARDANOSCAN_PREPROD_TX}${accepted.txHash}`} target="_blank" rel="noreferrer">
              {t.scan}
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

/** The merchant filter: a styled popover list instead of the browser's own select. */
function FilterDropdown({
  label,
  allLabel,
  options,
  value,
  onChange,
}: {
  label: string;
  allLabel: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const id = useId();
  const all = [{ value: "", label: allLabel }, ...options];
  const selectedIndex = Math.max(0, all.findIndex((o) => o.value === value));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // The list takes focus when it opens; aria-activedescendant names the highlighted option.
  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(`${id}-opt-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, active, id]);

  const openAt = (index: number) => {
    setActive(index);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  const choose = (index: number) => {
    onChange(all[index].value);
    close();
  };

  const onButtonKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      openAt(selectedIndex);
    }
  };
  const onListKey = (e: React.KeyboardEvent) => {
    const next = listboxKey(e.key, active, all.length);
    if (next === "close") {
      e.preventDefault();
      close();
    } else if (next === "select") {
      e.preventDefault();
      choose(active);
    } else if (next === "tab") {
      setOpen(false);
    } else if (typeof next === "number") {
      e.preventDefault();
      setActive(next);
    }
  };

  const current = options.find((o) => o.value === value)?.label;
  return (
    <div className="dd" ref={ref}>
      <button
        ref={buttonRef}
        type="button"
        className={`pn-chip dd-trigger${value ? " is-on" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-label={current ? `${label}: ${current}` : label}
        onClick={() => (open ? setOpen(false) : openAt(selectedIndex))}
        onKeyDown={onButtonKey}
      >
        {current ?? label}
        <ChevronDown size={13} strokeWidth={2} aria-hidden="true" className={open ? "dd-chev is-open" : "dd-chev"} />
      </button>
      {open && (
        <ul
          ref={listRef}
          id={`${id}-list`}
          className="dd-menu"
          role="listbox"
          aria-label={label}
          tabIndex={-1}
          aria-activedescendant={`${id}-opt-${active}`}
          onKeyDown={onListKey}
        >
          {all.map((o, i) => (
            <li
              key={o.value || "__all"}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={value === o.value}
              className={[value === o.value ? "is-sel" : "", i === active ? "is-active" : ""].join(" ").trim()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(i)}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
