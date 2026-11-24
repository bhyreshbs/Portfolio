import type Lenis from "lenis";

/*
 * The page's Lenis instance (set by SmoothScrollProvider when smooth scrolling is on), so
 * programmatic scrolls go through Lenis instead of fighting it with the browser's own
 * smooth scroll.
 */
let instance: Lenis | null = null;

export function setLenis(lenis: Lenis | null) {
  instance = lenis;
}

/** Scroll to a position: through Lenis when it's running, natively otherwise. */
export function smoothScrollTo(top: number) {
  if (instance) instance.scrollTo(top, { duration: 1.6, easing: (t) => 1 - Math.pow(1 - t, 4) });
  else window.scrollTo({ top, behavior: "smooth" });
}
