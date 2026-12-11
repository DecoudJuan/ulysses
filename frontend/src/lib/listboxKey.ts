/**
 * Keyboard handling for an open listbox (ARIA APG pattern): what a key does
 * given the highlighted option. A number is the new highlighted index.
 */
export type ListboxAction = number | "select" | "close" | "tab" | null;

export function listboxKey(key: string, active: number, count: number): ListboxAction {
  if (count <= 0) return key === "Escape" ? "close" : null;
  switch (key) {
    case "ArrowDown":
      return Math.min(active + 1, count - 1);
    case "ArrowUp":
      return Math.max(active - 1, 0);
    case "Home":
    case "PageUp":
      return 0;
    case "End":
    case "PageDown":
      return count - 1;
    case "Enter":
    case " ":
      return "select";
    case "Escape":
      return "close";
    case "Tab":
      return "tab";
    default:
      return null;
  }
}
