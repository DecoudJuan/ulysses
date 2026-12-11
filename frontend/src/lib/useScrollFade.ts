import { useCallback, useRef } from "react";

/**
 * Marks a scroll container with data-fade="top", "bottom" or "both" while
 * there is hidden content in that direction, so CSS can fade the edge. Returns
 * a callback ref to put on the container.
 */
export function useScrollFade<T extends HTMLElement>() {
  const cleanup = useRef<(() => void) | null>(null);

  return useCallback((el: T | null) => {
    cleanup.current?.();
    cleanup.current = null;
    if (!el) return;

    const update = () => {
      const top = el.scrollTop > 2;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      const value = top && bottom ? "both" : top ? "top" : bottom ? "bottom" : "";
      if (value) el.dataset.fade = value;
      else delete el.dataset.fade;
    };

    update();
    el.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(el);
    const mutate = new MutationObserver(update);
    mutate.observe(el, { childList: true, subtree: true, characterData: true });
    cleanup.current = () => {
      el.removeEventListener("scroll", update);
      resize.disconnect();
      mutate.disconnect();
    };
  }, []);
}
