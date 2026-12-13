import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useLang } from "../../lib/lang";

const T = {
  es: { aside: "Historial y contrato", panel: "Panel", history: "Historial", contract: "Contrato" },
  en: { aside: "History and contract", panel: "Panel", history: "History", contract: "Contract" },
} as const;

type Tab = "historial" | "contrato";
// Dev only (?shot=…tab-contrato): the captures of the contract.
const DEV_TAB: Tab | null = import.meta.env.DEV && location.search.includes("tab-contrato") ? "contrato" : null;

/**
 * Right panel: a glass card with a segmented control on top, Historial or
 * Contrato. Tabs follow the ARIA pattern (arrows move, the panel is labelled
 * by its tab); the content slides in from the side of the tab chosen.
 */
export function SidePanel({ count, history, contract }: { count: number | null; history: ReactNode; contract: ReactNode }) {
  const t = T[useLang().lang];
  const [tab, setTab] = useState<Tab>(DEV_TAB ?? "historial");
  const [dir, setDir] = useState<"left" | "right">("right");
  const refs = { historial: useRef<HTMLButtonElement>(null), contrato: useRef<HTMLButtonElement>(null) };

  const choose = (next: Tab, focus = false) => {
    if (next === tab) return;
    setDir(next === "contrato" ? "right" : "left");
    setTab(next);
    if (focus) refs[next].current?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const next: Tab = e.key === "Home" ? "historial" : e.key === "End" ? "contrato" : tab === "historial" ? "contrato" : "historial";
      choose(next, true);
    }
  };

  return (
    <aside className="pn-side" aria-label={t.aside}>
      <div className={`pn-tabs at-${tab}`} role="tablist" aria-label={t.panel} onKeyDown={onKey}>
        <span className="pn-tabs-thumb" aria-hidden="true" />
        <button
          ref={refs.historial}
          id="tab-historial"
          role="tab"
          type="button"
          aria-selected={tab === "historial"}
          aria-controls="panel-historial"
          tabIndex={tab === "historial" ? 0 : -1}
          onClick={() => choose("historial")}
        >
          {t.history}
        </button>
        <button
          ref={refs.contrato}
          id="tab-contrato"
          role="tab"
          type="button"
          aria-selected={tab === "contrato"}
          aria-controls="panel-contrato"
          tabIndex={tab === "contrato" ? 0 : -1}
          onClick={() => choose("contrato")}
        >
          {t.contract}{count !== null && <span className="num"> · {count}</span>}
        </button>
      </div>
      {/* Both stay mounted (the search and filters survive a switch); the animation replays when one shows. */}
      <div id="panel-historial" role="tabpanel" aria-labelledby="tab-historial" className={`pn-tabpanel from-${dir}`} hidden={tab !== "historial"}>
        {history}
      </div>
      <div id="panel-contrato" role="tabpanel" aria-labelledby="tab-contrato" className={`pn-tabpanel from-${dir}`} hidden={tab !== "contrato"}>
        {contract}
      </div>
    </aside>
  );
}
