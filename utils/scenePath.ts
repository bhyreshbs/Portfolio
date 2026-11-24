/*
 * The camera path, shared by the 3D camera (Workbench) and the navigation (SceneRail), so
 * both always agree on where the camera is.
 *
 * Every section that has a camera stop is marked in the DOM with data-stop="<id>". The
 * stop's anchor is the scroll position at which its top reaches the top of the viewport:
 * there the camera rests on that stop's object. Between two anchors the camera holds on the
 * earlier stop while its content is read, then travels to the next one over the last screen
 * of scrolling before the next anchor.
 *
 * Progress is continuous: 0 = desk, 1 = about, 1.5 = halfway from about to skills.
 */

import { smoothScrollTo } from "@/utils/lenis";

export type StopId = "desk" | "about" | "skills" | "work" | "contact";

let ids: StopId[] = [];
let anchors: number[] = [];
let observing = false;
const listeners = new Set<() => void>();

function measure() {
  const els = Array.from(document.querySelectorAll<HTMLElement>("[data-stop]"));
  ids = els.map((el) => el.dataset.stop as StopId);
  anchors = els.map((el, i) => (i === 0 ? 0 : el.getBoundingClientRect().top + window.scrollY));
  listeners.forEach((l) => l());
}

/** Measure once and keep measurements fresh as the layout changes (filters, fonts, resize). */
function ensureMeasured() {
  if (observing || typeof window === "undefined") return;
  observing = true;
  measure();
  new ResizeObserver(() => measure()).observe(document.body);
  window.addEventListener("resize", measure);
}

/** Subscribe to re-measurements (stop list or anchor positions changed). */
export function onStopsChange(listener: () => void) {
  ensureMeasured();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function stopIds() {
  ensureMeasured();
  return ids;
}

const smooth = (x: number) => x * x * x * (x * (x * 6 - 15) + 10); // smootherstep
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Scroll distance over which the camera travels into stop k (from stop k - 1). */
function travelInto(k: number, vh: number) {
  return Math.min(vh, (anchors[k] - anchors[k - 1]) * 0.9);
}

/** Continuous position along the camera path for a scroll position. */
export function pathProgress(y = window.scrollY) {
  ensureMeasured();
  const vh = window.innerHeight;
  let p = 0;
  for (let k = 1; k < anchors.length; k++) {
    const a = anchors[k];
    const travel = travelInto(k, vh);
    if (y >= a) {
      p = k;
      continue;
    }
    if (y > a - travel) p = k - 1 + smooth((y - (a - travel)) / travel);
    break;
  }
  return p;
}

/**
 * Progress 0–1 through a stop's hold: the stretch of scrolling after the camera has arrived
 * and before it starts travelling to the next stop. Drives in-place moments such as the
 * polaroid turning over.
 */
export function holdProgress(id: StopId, y = window.scrollY) {
  ensureMeasured();
  const k = ids.indexOf(id);
  if (k < 0) return 0;
  const vh = window.innerHeight;
  const start = anchors[k];
  const end = k + 1 < anchors.length ? anchors[k + 1] - travelInto(k + 1, vh) : document.documentElement.scrollHeight - vh;
  return clamp01((y - start) / Math.max(1, end - start));
}

/** Index of a stop on the path (-1 if it isn't on the page). */
export function stopIndex(id: StopId) {
  ensureMeasured();
  return ids.indexOf(id);
}

/** Scroll so the camera arrives at a stop. */
export function scrollToStop(id: StopId) {
  ensureMeasured();
  const i = ids.indexOf(id);
  if (i < 0) return;
  smoothScrollTo(anchors[i]);
}
