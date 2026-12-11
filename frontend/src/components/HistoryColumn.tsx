import { useEffect, useId, useMemo, useRef, useState } from "react";
import { listboxKey } from "../lib/listboxKey";
import { ChevronDown, ExternalLink, Search } from "lucide-react";
import type { HistoryEntry } from "../lib/history";
import { clauseLabel } from "../lib/clauses";
import { formatAda, shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";
import { useScrollFade } from "../lib/useScrollFade";

const CARDANOSCAN_PREPROD_TX = "https://preprod.cardanoscan.io/transaction/";

type Filter = "all" | "accepted" | "rejected";

function who(entry: HistoryEntry): string {
  return getMerchantMeta(entry.to)?.name ?? shortAddress(entry.to);
}

function statusOf(entry: HistoryEntry): { text: string; tone: "ok" | "wait" | "bad" | "dim" } {
  if (entry.kind === "accepted") {
    if (entry.confirmation === "confirmed") return { text: "aceptado", tone: "ok" };
    if (entry.confirmation === "unconfirmed") return { text: "sin confirmar", tone: "dim" };
    return { text: "enviado, esperando la red", tone: "wait" };
  }
  if (entry.kind === "rejected") return { text: clauseLabel(entry.clause).replace("Frenada", "frenado"), tone: "bad" };
  return { text: "rechazado por vos", tone: "bad" };
}

function dayLabel(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, today)) return "Hoy";
  if (same(d, yesterday)) return "Ayer";
  return d.toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short" });
}

/** Right column: every attempt, newest first, grouped by day, with search and filters. */
export function HistoryColumn({
  entries,
  loading,
  merchantNames = [],
}: {
  entries: HistoryEntry[];
  loading?: boolean;
  /** The wallet's merchants by name: the filter offers them before any payment. */
  merchantNames?: string[];
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [merchant, setMerchant] = useState("");
  const [query, setQuery] = useState("");
  const scrollFade = useScrollFade<HTMLDivElement>();
  const seen = useRef<Set<string>>(new Set());
  const fresh = entries.filter((e) => !seen.current.has(e.id)).map((e) => e.id);
  useEffect(() => {
    for (const id of fresh) seen.current.add(id);
  });

  const merchants = useMemo(
    () => [...new Set([...merchantNames, ...entries.map(who)])].sort(),
    [entries, merchantNames],
  );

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
      const label = dayLabel(e.at);
      let day = out.find((d) => d.label === label);
      if (!day) out.push((day = { label, total: 0n, items: [] }));
      day.items.push(e);
      if (e.kind === "accepted") day.total += e.lovelace;
    }
    return out;
  }, [filtered]);

  const accepted = entries.filter((e) => e.kind === "accepted").length;

  return (
    <section className="panel glass history-panel" data-column="operaciones" aria-label="Historial">
      <header className="panel-head">
        <h2>Historial</h2>
        <span className="muted small">
          {accepted} pagos · {entries.length - accepted} frenados
        </span>
      </header>

      <div className="history-search well">
        <Search size={14} strokeWidth={1.8} aria-hidden="true" />
        <label htmlFor="history-q" className="sr-only">
          Buscar en el historial
        </label>
        <input
          id="history-q"
          type="search"
          placeholder="Buscar comercio, monto o transacción"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="history-filters">
        <FilterDropdown
          label="Estado"
          allLabel="Todos los estados"
          options={[
            { value: "accepted", label: "Aceptados" },
            { value: "rejected", label: "Frenados" },
          ]}
          value={filter === "all" ? "" : filter}
          onChange={(v) => setFilter((v || "all") as Filter)}
        />
        {merchants.length > 0 && (
          <FilterDropdown
            label="Comercio"
            allLabel="Todos los comercios"
            options={merchants.map((m) => ({ value: m, label: m }))}
            value={merchant}
            onChange={setMerchant}
          />
        )}
      </div>

      <div className="history-scroll" ref={scrollFade}>
        {loading ? (
          <>
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </>
        ) : days.length === 0 ? (
          <p className="muted small">
            {entries.length === 0 ? "Todavía no hubo operaciones. Pedile algo al agente." : "Nada coincide con la búsqueda."}
          </p>
        ) : (
          days.map((day) => (
            <div key={day.label} className="history-day">
              <div className="history-day-head">
                <span>{day.label}</span>
                {day.total > 0n && <span className="num">{formatAda(day.total)}</span>}
              </div>
              <ul>
                {day.items.map((e) => (
                  <HistoryRow key={e.id} entry={e} isNew={fresh.includes(e.id)} />
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function HistoryRow({ entry, isNew }: { entry: HistoryEntry; isNew: boolean }) {
  const s = statusOf(entry);
  return (
    <li className={`history-row${isNew ? " row-enter" : ""}`} data-history-row={entry.id}>
      <span className="history-time num">
        {new Date(entry.at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}
      </span>
      <div className="history-main">
        <span className="history-who" title={entry.to}>
          {who(entry)}
        </span>
        <span className={`history-status tone-${s.tone}`} title={entry.kind === "rejected" ? entry.message : undefined}>
          {s.text}
          {entry.kind === "accepted" && (
            <a
              className="history-link"
              href={`${CARDANOSCAN_PREPROD_TX}${entry.txHash}`}
              target="_blank"
              rel="noreferrer"
              aria-label="Ver la transacción en cardanoscan"
              title={entry.txHash}
            >
              <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
            </a>
          )}
        </span>
      </div>
      <span className="history-amount num">{formatAda(entry.lovelace)}</span>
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
        className={`pill-filter dd-trigger${value ? " is-on" : ""}`}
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
