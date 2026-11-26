import type Lenis from "lenis";

/*
 * The page's Lenis instance (set by SmoothScrollProvider when smooth scrolling is on), so
 * programmatic scrolls go through Lenis instead of fighting it with the browser's own
 * scroll.
 */
let instance: Lenis | null = null;

export function setLenis(lenis: Lenis | null) {
  instance = lenis;
}

/** Jump to a position with no scrolling in between (the camera glides there by itself). */
export function jumpScrollTo(top: number) {
  if (instance) instance.scrollTo(top, { immediate: true, force: true });
  else window.scrollTo({ top, behavior: "instant" });
}
