/*
 * The camera path, shared by the 3D camera (Workbench) and the navigation (LiquidNav), so
 * both always agree on where the camera is.
 *
 * Every section that has a camera stop is marked in the DOM with data-stop="<id>". The
 * stop's anchor is the scroll position at which its top reaches the top of the viewport:
 * there the camera rests on that stop's object. Between two anchors the camera holds on the
 * earlier stop while its content is read, then travels to the next one over the last screen
 * of scrolling before the next anchor.
 *
 * Progress is continuous: 0 = desk, 1 = about, 1.5 = halfway from about to skills.
 *
 * The stop list and anchors live in the shared store (state/sceneStore); the scroll position
 * comes from `scrollRef`, which ScrollTrigger keeps current (scroll/setupScroll).
 */

import { jumpScrollTo } from "@/utils/lenis";
import { cameraJump, scrollRef, useScene, type StopId } from "@/state/sceneStore";

export type { StopId };

let observing = false;

const sameList = <T,>(a: T[], b: T[]) => a.length === b.length && a.every((v, i) => v === b[i]);

function measure() {
  const els = Array.from(document.querySelectorAll<HTMLElement>("[data-stop]"));
  const stops = els.map((el) => el.dataset.stop as StopId);
  const anchors = els.map((el, i) => (i === 0 ? 0 : el.getBoundingClientRect().top + window.scrollY));
  const now = useScene.getState();
  // only publish real changes: every subscriber (the canvas among them) wakes on a change
  if (!sameList(stops, now.stops) || !sameList(anchors, now.anchors)) useScene.setState({ stops, anchors });
}

/** Measure once and keep measurements fresh as the layout changes (filters, fonts, resize). */
export function ensureMeasured() {
  if (observing || typeof window === "undefined") return;
  observing = true;
  measure();
  new ResizeObserver(() => measure()).observe(document.body);
  window.addEventListener("resize", measure);
}

export function stopIds() {
  ensureMeasured();
  return useScene.getState().stops;
}

const smooth = (x: number) => x * x * x * (x * (x * 6 - 15) + 10); // smootherstep
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Scroll distance over which the camera travels into stop k (from stop k - 1). */
export function travelInto(anchors: number[], k: number, vh: number) {
  return Math.min(vh, (anchors[k] - anchors[k - 1]) * 0.9);
}

/** Continuous position along the camera path for a scroll position. */
export function pathProgress(y = scrollRef.y) {
  ensureMeasured();
  const { anchors } = useScene.getState();
  const vh = window.innerHeight;
  let p = 0;
  for (let k = 1; k < anchors.length; k++) {
    const a = anchors[k];
    const travel = travelInto(anchors, k, vh);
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
export function holdProgress(id: StopId, y = scrollRef.y) {
  ensureMeasured();
  const { stops, anchors } = useScene.getState();
  const k = stops.indexOf(id);
  if (k < 0) return 0;
  const vh = window.innerHeight;
  const start = anchors[k];
  const end = k + 1 < anchors.length ? anchors[k + 1] - travelInto(anchors, k + 1, vh) : document.documentElement.scrollHeight - vh;
  return clamp01((y - start) / Math.max(1, end - start));
}

/**
 * Go to a point in a stop's hold (0 its start, 1 its end) directly, like a navbar jump: the scroll
 * lands at once, so a step-by-step hold (the Work projects) goes straight from one step to the
 * other without passing the ones between. The camera stays where it is (same stop).
 */
export function scrollToHold(id: StopId, fraction: number) {
  ensureMeasured();
  const { stops, anchors } = useScene.getState();
  const k = stops.indexOf(id);
  if (k < 0) return;
  const vh = window.innerHeight;
  const start = anchors[k];
  const end = k + 1 < anchors.length ? anchors[k + 1] - travelInto(anchors, k + 1, vh) : document.documentElement.scrollHeight - vh;
  jumpScrollTo(start + (end - start) * clamp01(fraction));
}

/** Index of a stop on the path (-1 if it isn't on the page). */
export function stopIndex(id: StopId) {
  ensureMeasured();
  return useScene.getState().stops.indexOf(id);
}

/**
 * Go straight to a stop. The scroll position jumps there at once, so the camera never passes the
 * stops in between: it flies from where it is to the new stop's pose (see Rig in Scene).
 */
export function scrollToStop(id: StopId) {
  ensureMeasured();
  const { stops, anchors } = useScene.getState();
  const i = stops.indexOf(id);
  if (i < 0) return;
  Object.assign(cameraJump, { pending: true, active: false, y: anchors[i], at: performance.now() });
  jumpScrollTo(anchors[i]);
}
