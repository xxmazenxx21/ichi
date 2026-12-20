import { useCallback, useEffect, useState, type RefObject } from "react";

/** where a shelf's row is: the arrow buttons and the "→" follow it */
export type ShelfEdges = { overflows: boolean; atStart: boolean; atEnd: boolean };

/** a press that moves less than this is a click, not a drag */
const DRAG_FROM = 4;
/** how far a released row still glides: ms of its last speed */
const GLIDE_MS = 220;

/**
 * A menu shelf's row. It is a native scroller with scroll-snap: swipes, trackpads, arrow keys and
 * shift+wheel are the browser's own, and vertical scrolling is never touched. This only adds what
 * the browser has not got: dragging with a mouse, the arrow buttons, and shift+wheel where the
 * browser still reports it as vertical (Lenis would take it for the page).
 */
export function useShelf(ref: RefObject<HTMLElement | null>): ShelfEdges & { page: (direction: 1 | -1) => void } {
  const [edges, setEdges] = useState<ShelfEdges>({ overflows: false, atStart: true, atEnd: true });

  useEffect(() => {
    const row = ref.current;
    if (!row) return;

    const read = () => {
      const room = row.scrollWidth - row.clientWidth;
      const at = Math.abs(row.scrollLeft);
      const next = { overflows: room > 1, atStart: at <= 1, atEnd: at >= room - 1 };
      setEdges((e) => (e.overflows === next.overflows && e.atStart === next.atStart && e.atEnd === next.atEnd ? e : next));
    };
    row.addEventListener("scroll", read, { passive: true });
    const resized = new ResizeObserver(read);
    resized.observe(row);

    const onWheel = (event: WheelEvent) => {
      if (!event.shiftKey || event.deltaX !== 0 || event.deltaY === 0) return;
      event.preventDefault();
      event.stopPropagation();
      row.scrollBy({ left: event.deltaY, behavior: "instant" });
    };
    row.addEventListener("wheel", onWheel, { passive: false });

    let press: { id: number; x: number; from: number; dragging: boolean } | null = null;
    let last = { x: 0, t: 0, speed: 0 };
    const settled = () => {
      if (!press) row.removeAttribute("data-dragging");
    };
    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.button !== 0 || row.scrollWidth <= row.clientWidth) return;
      press = { id: event.pointerId, x: event.clientX, from: row.scrollLeft, dragging: false };
      last = { x: event.clientX, t: event.timeStamp, speed: 0 };
    };
    const onMove = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) return;
      const moved = event.clientX - press.x;
      if (!press.dragging) {
        if (Math.abs(moved) < DRAG_FROM) return;
        press.dragging = true;
        row.setPointerCapture(event.pointerId);
        row.setAttribute("data-dragging", ""); // snapping off while the hand has it (menu.css)
      }
      const dt = event.timeStamp - last.t;
      if (dt > 0) last = { x: event.clientX, t: event.timeStamp, speed: (event.clientX - last.x) / dt };
      row.scrollLeft = press.from - moved;
    };
    const onUp = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) return;
      const { dragging } = press;
      press = null;
      if (!dragging) return;
      // glide to the cup nearest to where it was heading, then give snapping back
      const pad = parseFloat(getComputedStyle(row).scrollPaddingInlineStart) || 0;
      const speed = event.timeStamp - last.t > 80 ? 0 : last.speed;
      const heading = row.scrollLeft - speed * GLIDE_MS;
      const edge = row.getBoundingClientRect().left + pad;
      const stops = Array.from(row.querySelectorAll("li"), (li) => li.getBoundingClientRect().left - edge + row.scrollLeft);
      const left = stops.reduce((best, stop) => (Math.abs(stop - heading) < Math.abs(best - heading) ? stop : best), stops[0] ?? 0);
      const max = row.scrollWidth - row.clientWidth;
      const goal = Math.min(max, left);
      if (Math.abs(goal - row.scrollLeft) < 1) return settled();
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.scrollTo({ left: goal, behavior: calm ? "instant" : "smooth" });
    };
    row.addEventListener("pointerdown", onDown);
    row.addEventListener("pointermove", onMove);
    row.addEventListener("pointerup", onUp);
    row.addEventListener("pointercancel", onUp);
    row.addEventListener("scrollend", settled);

    return () => {
      resized.disconnect();
      row.removeEventListener("scroll", read);
      row.removeEventListener("wheel", onWheel);
      row.removeEventListener("pointerdown", onDown);
      row.removeEventListener("pointermove", onMove);
      row.removeEventListener("pointerup", onUp);
      row.removeEventListener("pointercancel", onUp);
      row.removeEventListener("scrollend", settled);
    };
  }, [ref]);

  const page = useCallback(
    (direction: 1 | -1) => {
      const row = ref.current;
      if (!row) return;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const inline = getComputedStyle(row).direction === "rtl" ? -1 : 1;
      row.scrollBy({ left: direction * inline * row.clientWidth * 0.6, behavior: calm ? "instant" : "smooth" });
    },
    [ref],
  );

  return { ...edges, page };
}
