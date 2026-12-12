import gsap from "gsap";
import { scrollRef, useScene } from "@/state/sceneStore";
import { ensureMeasured, pathProgress, travelInto } from "@/utils/scenePath";

/*
 * Section text that behaves like the camera ("rack focus"), on every layout (side by side, and stacked on phones).
 *
 * Each section's panel holds its resting place on screen while the camera flies in and out, so
 * text never drifts through the empty stretch between two sections. Instead it comes into focus
 * as the camera lands on the section's object, from blurred and faint to sharp, a block at a time
 * from the top (label, title, lede, body), and goes out of focus the same way as the camera
 * leaves. The two never overlap: the outgoing text is gone within the first 40% of the flight,
 * the incoming one resolves over its last 45%.
 *
 * Long sections (Work) scroll normally while the camera rests on them; their text holds and
 * defocuses once the camera sets off. The hero has its own exit (CinematicHero) and is left out.
 *
 * A navigation jump (navbar) lands exactly on a stop, where every value here is at rest: the text
 * is simply there, with no effect. The lite tier (which includes reduced motion) gets the hold and a
 * plain opacity change, without the blur.
 */

const OUT_SPAN = 0.4; // share of the flight away over which the text defocuses
const IN_FROM = 0.55; // share of the flight in after which the text starts to resolve
const IN_SPAN = 0.4;
const STAGGER = 0.12; // how far behind the block above each block resolves (share of the effect)
const MAX_BLUR = 10; // px

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (x: number) => x * x * (3 - 2 * x);

type Shot = {
  k: number; // stop index on the camera path
  panel: HTMLElement;
  blocks: HTMLElement[];
  restEnd: number; // scroll distance from the anchor to the end of the rest (hold or long scroll)
  last: string; // last applied state, to skip identical writes
};

export function setupShotText() {
  let shots: Shot[] = [];
  let lastY = Number.NaN;
  let dirty = true;

  const collect = () => {
    ensureMeasured();
    const vh = window.innerHeight;
    shots.forEach(reset);
    shots = [];
    const { stops } = useScene.getState();
    document.querySelectorAll<HTMLElement>("[data-stop]").forEach((section) => {
      const stop = section.dataset.stop;
      if (!stop || stop === "desk") return;
      const panel = section.querySelector<HTMLElement>("[data-panel]");
      if (!panel) return;
      shots.push({
        k: stops.indexOf(stop as (typeof stops)[number]),
        panel,
        blocks: Array.from(panel.children) as HTMLElement[],
        // a hold section rests for its extra screen; a long one for as long as it scrolls
        restEnd: Math.max(0, section.offsetHeight - vh),
        last: "",
      });
    });
    dirty = true;
  };

  const reset = (s: Shot) => {
    s.panel.style.transform = "";
    s.panel.style.pointerEvents = "";
    s.panel.style.removeProperty("--focus");
    s.blocks.forEach((b) => {
      b.style.opacity = "";
      b.style.filter = "";
    });
  };

  const update = () => {
    const y = scrollRef.y;
    if (!dirty && y === lastY) return;
    dirty = false;
    lastY = y;
    if (!shots.length) return;
    const { anchors } = useScene.getState();
    const vh = window.innerHeight;
    const p = pathProgress(y);
    const blur = document.documentElement.dataset.tier !== "lite";

    for (const s of shots) {
      const { k } = s;
      if (k < 0 || anchors[k] === undefined) continue;
      const restStart = anchors[k];
      const restEnd = restStart + s.restEnd;
      const travelIn = travelInto(anchors, k, vh);
      const next = k + 1 < anchors.length ? anchors[k + 1] : Infinity;
      const travelOut = next === Infinity ? 0 : travelInto(anchors, k + 1, vh);
      // hold the panel in place from the start of the flight in until it has defocused on the way out
      const holdBefore = travelIn;
      const holdAfter = next === Infinity ? 0 : Math.max(0, next - travelOut - restEnd) + travelOut * 0.5;
      const shift = Math.min(0, Math.max(-holdBefore, y - restStart)) + Math.min(holdAfter, Math.max(0, y - restEnd));

      // focus: resolves late in the flight in, dissolves early in the flight out
      const focusIn = clamp01((p - (k - 1) - IN_FROM) / IN_SPAN);
      const focusOut = 1 - clamp01((p - k) / OUT_SPAN);
      const focus = Math.min(focusIn, focusOut);

      const key = `${Math.round(shift)}|${focus.toFixed(3)}|${blur}`;
      if (key === s.last) continue;
      s.last = key;

      s.panel.style.transform = shift ? `translate3d(0, ${shift}px, 0)` : "";
      s.panel.style.pointerEvents = focus < 0.5 ? "none" : "";
      s.panel.style.setProperty("--focus", focus >= 1 ? "1" : ease(focus).toFixed(3)); // the daylight card (globals.css) fades with the text
      const n = s.blocks.length;
      s.blocks.forEach((b, i) => {
        // each block runs a little behind the one above it; all are sharp at focus 1
        const f = ease(clamp01((focus - STAGGER * i) / (1 - STAGGER * (n - 1))));
        b.style.opacity = f >= 1 ? "" : String(f);
        b.style.filter = f >= 1 || !blur ? "" : `blur(${((1 - f) * MAX_BLUR).toFixed(2)}px)`;
      });
    }
  };

  collect();
  update();
  gsap.ticker.add(update);
  const onResize = () => collect();
  window.addEventListener("resize", onResize);
  // re-measured stops (fonts, layout) move the anchors
  const off = useScene.subscribe((s, prev) => {
    if (s.anchors !== prev.anchors || s.stops !== prev.stops) collect();
  });

  return () => {
    gsap.ticker.remove(update);
    window.removeEventListener("resize", onResize);
    off();
    shots.forEach(reset);
  };
}
