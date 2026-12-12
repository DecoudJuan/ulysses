import { useEffect, useId, useRef, type ReactNode } from "react";

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A round icon button in the header and the popover it opens under it. Only
 * one is open at a time (the header keeps which); Escape or a click outside
 * closes it and the focus goes back to the button. Not modal: Tab can leave,
 * and leaving closes it.
 */
export function HeaderMenu({
  label,
  title,
  icon,
  open,
  onOpenChange,
  wide = false,
  buttonProps,
  children,
}: {
  label: string;
  title: string;
  icon: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wide?: boolean;
  buttonProps?: Record<string, string>;
  children: ReactNode;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    // The first control inside takes the focus.
    const raf = requestAnimationFrame(() => pop.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus());
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) onOpenChange(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, onOpenChange]);

  return (
    <div
      className="pn-menu-wrap"
      ref={wrap}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.stopPropagation();
          onOpenChange(false);
          button.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (open && e.relatedTarget && wrap.current && !wrap.current.contains(e.relatedTarget as Node)) onOpenChange(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className={`pn-ib${open ? " is-on" : ""}`}
        aria-label={label}
        title={title}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? id : undefined}
        onClick={() => onOpenChange(!open)}
        {...buttonProps}
      >
        {icon}
      </button>
      {open && (
        <div ref={pop} id={id} className={`pn-pop${wide ? " is-wide" : ""}`} role="dialog" aria-label={label}>
          {children}
        </div>
      )}
    </div>
  );
}

/** The three header icons, drawn to match the approved design (1.8 px stroke, 16 px). */
export const Icons = {
  appearance: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" />
    </svg>
  ),
  demo: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" />
    </svg>
  ),
  settings: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
    </svg>
  ),
};
