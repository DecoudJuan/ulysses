import { useEffect, useId, useMemo, useRef, useState } from "react";
import { listboxKey } from "../lib/listboxKey";
import { ChevronDown, Search } from "lucide-react";
import type { HistoryEntry } from "../lib/history";
import { clauseTag } from "../lib/clauses";
import { formatAda, shortAddress } from "../lib/format";
import { getMerchantMeta } from "../lib/merchantMeta";
import { useScrollFade } from "../lib/useScrollFade";
import { CopyButton } from "./panel/CopyButton";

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
  if (entry.kind === "rejected") return { text: `frenado ${clauseTag(entry.clause).split(" ")[0]}`, tone: "bad" };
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
  clausesOk,
}: {
  entries: HistoryEntry[];
  loading?: boolean;
  /** The wallet's merchants by name: the filter offers them before any payment. */
  merchantNames?: string[];
  /** The §7 fee for an amount, or null when this deployment has none. */
  protocolFee: (lovelace: bigint) => bigint | null;
  /** The clauses a payment goes through ("§1 §2 … ok"). */
  clausesOk: number[];
}) {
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
      const label = dayLabel(e.at);
      let day = out.find((d) => d.label === label);
      if (!day) out.push((day = { label, total: 0n, items: [] }));
      day.items.push(e);
      if (e.kind === "accepted") day.total += e.lovelace;
    }
    return out;
  }, [filtered]);

  return (
    <div className="pn-history">
      <div className="pn-search">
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

      <div className="pn-filters">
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

      <div className="pn-scroll pn-history-scroll" ref={scrollFade}>
        {loading ? (
          <div className="pn-skeletons" aria-busy="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : days.length === 0 ? (
          <p className="pn-empty">{entries.length === 0 ? "Todavía no hubo operaciones. Pedile algo al agente." : "Nada coincide con la búsqueda."}</p>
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
                    clausesOk={clausesOk}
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
  clausesOk,
}: {
  entry: HistoryEntry;
  isNew: boolean;
  open: boolean;
  onToggle: () => void;
  protocolFee: (lovelace: bigint) => bigint | null;
  clausesOk: number[];
}) {
  const s = statusOf(entry);
  const id = useId();
  const accepted = entry.kind === "accepted" ? entry : null;
  const info = useTxInfo(open && accepted ? accepted.txHash : null);
  const fee = accepted ? protocolFee(entry.lovelace) : null;
  const name = getMerchantMeta(entry.to)?.name;

  return (
    <li className={`pn-row${open ? " is-open" : ""}${isNew ? " row-enter" : ""}`} data-history-row={entry.id}>
      <button type="button" className="pn-row-head" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="pn-row-time num">
          {new Date(entry.at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}
        </span>
        <span className="pn-row-main">
          <span className={`pn-row-who${name ? "" : " mono"}`}>{who(entry)}</span>
          <span className={`pn-row-status tone-${s.tone}`}>{s.text}</span>
        </span>
        <span className="pn-row-amount num">{formatAda(entry.lovelace)}</span>
      </button>
      <div className="pn-row-more" id={id} role="region" aria-label={`Detalle: ${who(entry)}, ${formatAda(entry.lovelace)}`} inert={!open}>
        <div className="pn-row-more-inner">
          <dl className="pn-facts">
            {accepted && (
              <>
                <dt>Transacción</dt>
                <dd>
                  <span className="mono" title={accepted.txHash}>
                    {shortHash(accepted.txHash)}
                  </span>
                  <CopyButton value={accepted.txHash} label="Copiar la transacción" />
                </dd>
              </>
            )}
            <dt>Destino</dt>
            <dd>
              <span className="mono" title={entry.to}>
                {shortAddress(entry.to)}
              </span>
              <CopyButton value={entry.to} label="Copiar la dirección de destino" />
            </dd>
            {accepted && (
              <>
                <dt>Comisión de red</dt>
                <dd className="mono">{info?.fee != null ? formatAda(info.fee) : info ? "sin dato" : "leyendo…"}</dd>
                {fee !== null && (
                  <>
                    <dt>Comisión Ulysses</dt>
                    <dd className="mono">{formatAda(fee)} (§7)</dd>
                  </>
                )}
                <dt>Cláusulas</dt>
                <dd className="mono">{clausesOk.length ? `${clausesOk.map((n) => `§${n}`).join(" ")} ok` : "ok"}</dd>
                {info?.block != null && (
                  <>
                    <dt>Bloque</dt>
                    <dd className="mono">{info.block.toLocaleString("es-AR")}</dd>
                  </>
                )}
              </>
            )}
            {entry.kind === "rejected" && (
              <>
                <dt>Cláusula</dt>
                <dd className="mono tone-bad">{clauseTag(entry.clause)}</dd>
                <dt>Motivo</dt>
                <dd>{entry.message}</dd>
                <dt>Transacción</dt>
                <dd>No se envió ninguna.</dd>
              </>
            )}
            {entry.kind === "rejected-by-owner" && (
              <>
                <dt>Motivo</dt>
                <dd>Lo rechazaste vos. No se envió nada.</dd>
              </>
            )}
          </dl>
          {accepted && (
            <a className="pn-link" href={`${CARDANOSCAN_PREPROD_TX}${accepted.txHash}`} target="_blank" rel="noreferrer">
              Ver en Cardanoscan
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
