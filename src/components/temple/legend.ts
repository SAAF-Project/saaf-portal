import { useEffect, useState, type RefObject } from "react";

/**
 * How much room the engine's legend takes at the bottom of the page, so a view that fills the page ends above it at every
 * width (the legend wraps onto more rows on a narrower screen). Null until measured; the view's stylesheet has a fallback.
 */
export function useLegendHeight(root: RefObject<HTMLDivElement | null>): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const host = root.current?.closest(".temple-app");
    const legend = host?.querySelector('[data-tour="legend"]');
    if (!host || !legend || typeof ResizeObserver === "undefined") return;
    const measure = () => setHeight(Math.max(0, Math.round(host.getBoundingClientRect().bottom - legend.getBoundingClientRect().top)));
    const observer = new ResizeObserver(measure);
    observer.observe(legend);
    observer.observe(host);
    return () => observer.disconnect();
  }, [root]);
  return height;
}
