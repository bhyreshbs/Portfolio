import gsap from "gsap";
import type Lenis from "lenis";
import { cameraJump, useScene } from "@/state/sceneStore";
import { ensureMeasured, travelInto } from "@/utils/scenePath";
import { isSideBySide } from "@/utils/layout";

/*
 * Auto-navigation between sections (side-by-side layouts, smooth-scroll tiers).
 *
 * The page alternates between rests, where the camera sits on an object (a section's resting
 * place, the About and Skills holds, the whole length of the Work list), and flights, the scroll
 * over which the camera travels to the next object while the text is out of focus. Scrolling is
 * free everywhere, but the page never stays stopped part way through a flight: once the visitor's
 * scrolling has settled inside one, it is finished for them, smoothly, in the direction they last
 * scrolled. Down carries on to the next section; up goes back to the one before, even if they had
 * scrolled down a moment earlier, so a change of mind is followed rather than overruled.
 *
 * A rest made of steps (the Work hold, one step per project: `data-steps` on its section) snaps
 * step by step the same way: once the visitor settles, the page glides to the next step in the
 * direction they scrolled, so each scroll gesture moves one project. Past the last step it goes on
 * to the next section, and before the first it goes back to the previous one.
 *
 * Any input during that scroll (wheel, touch, keys) cancels it at once and hands back control.
 * Navigation jumps (navbar, a project's name) land on a rest or a step, so they never trigger it.
 */

// Quiet time after the visitor's last input before finishing a flight. The page may still be
// gliding from that input: the finish takes over the glide (ease-out, no pause and no second start)
const SETTLE_MS = 140;
const EDGE = 2; // px of tolerance at a rest's edge
const MIN_S = 0.6;
const MAX_S = 1.4;
const easeInOutCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);

type Zone = { from: number; to: number }; // a flight: from the end of one rest to the start of the next
// A stepped rest: its steps' centres, and where to go before the first and after the last
type Steps = { from: number; to: number; points: number[]; before: number; after: number };

export function setupAutoSnap(lenis: Lenis) {
  let zones: Zone[] = [];
  let stepped: Steps[] = [];
  // a stepped rest only snaps after the visitor's own input (not on landing from a jump)
  let armed = false;
  let dir = 1; // direction of the visitor's latest scrolling: 1 down, -1 up
  let lastInput = 0; // performance.now() of the last wheel, touch or key input
  let lastMove = 0; // of the last change in scroll position not caused by a snap
  let prevScroll = lenis.scroll;
  let snapping = false;
  let touching = false;

  const measure = () => {
    ensureMeasured();
    zones = [];
    stepped = [];
    if (!isSideBySide()) return;
    const { anchors } = useScene.getState();
    const vh = window.innerHeight;
    const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-stop]"));
    const restEnds: number[] = [];
    for (let k = 0; k + 1 < anchors.length; k++) {
      const next = anchors[k + 1];
      // a rest lasts as long as its section is taller than the screen, and ends where the next flight begins
      const restEnd = Math.min(anchors[k] + Math.max(0, (sections[k]?.offsetHeight ?? vh) - vh), next - travelInto(anchors, k + 1, vh));
      restEnds[k] = restEnd;
      if (next - restEnd > EDGE * 2) zones.push({ from: restEnd, to: next });
    }
    sections.forEach((section, k) => {
      const n = Number(section.dataset.steps);
      if (!n || k + 1 >= anchors.length) return;
      const from = anchors[k];
      const to = restEnds[k];
      if (to - from < n * 8) return;
      stepped.push({
        from,
        to,
        points: Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 0.5)) / n),
        // before the first step: back to the previous section's resting place; after the last: the next section
        before: k > 0 ? restEnds[k - 1] : 0,
        after: anchors[k + 1],
      });
    });
  };

  const cancel = () => {
    if (!snapping) return;
    snapping = false;
    // stop where it is; the visitor's own input carries on from here
    lenis.scrollTo(lenis.animatedScroll, { immediate: true, force: true });
  };

  const onInput = (deltaY: number) => {
    lastInput = performance.now();
    armed = true;
    if (deltaY) dir = Math.sign(deltaY);
    cancel();
  };

  // Lenis reports wheel (and touch) input before acting on it, so a snap is cancelled first
  const offVirtual = lenis.on("virtual-scroll", ({ deltaY }: { deltaY: number }) => onInput(deltaY));
  const onTouchStart = () => {
    touching = true;
    onInput(0);
  };
  const onTouchEnd = () => {
    touching = false;
    lastInput = performance.now();
  };
  // Page keys scroll through Lenis too, so keys, wheel and snapping share one smooth path (the
  // browser's own key scrolling works as well, see the Canvas style in Scene; this only makes it
  // glide like the wheel). Keys meant for a control are left alone.
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (t?.closest("input, textarea, select, button, a, [contenteditable], [role='radio'], [role='slider'], [data-lenis-prevent]")) return;
    const vh = window.innerHeight;
    const step: Record<string, number> = {
      ArrowDown: 120,
      ArrowUp: -120,
      PageDown: vh * 0.85,
      PageUp: -vh * 0.85,
      Space: (e.shiftKey ? -1 : 1) * vh * 0.85,
    };
    let target: number;
    if (e.code === "Home") target = 0;
    else if (e.code === "End") target = lenis.limit;
    else if (e.code in step) target = lenis.targetScroll + step[e.code];
    else return;
    e.preventDefault();
    onInput(target > lenis.scroll ? 1 : -1);
    lenis.scrollTo(Math.max(0, Math.min(lenis.limit, target)));
  };
  window.addEventListener("touchstart", onTouchStart, { passive: true });
  window.addEventListener("touchend", onTouchEnd, { passive: true });
  window.addEventListener("touchcancel", onTouchEnd, { passive: true });
  window.addEventListener("keydown", onKey);

  const tick = () => {
    const now = performance.now();
    const y = lenis.scroll;
    if (y !== prevScroll) {
      // movement from any source (scrollbar, keys, touch momentum) also says which way the visitor is going
      if (!snapping) {
        dir = Math.sign(y - prevScroll);
        lastMove = now;
      }
      prevScroll = y;
    }
    if (snapping || touching || (!zones.length && !stepped.length)) return;
    // not while the page is still loading (a reload restores the scroll position, maybe mid-flight)
    const { revealed, ready, sceneError } = useScene.getState();
    if (!revealed || !(ready || sceneError)) return;
    if (cameraJump.pending || cameraJump.active) {
      armed = false;
      return;
    }
    if (now - lastInput < SETTLE_MS) return;
    // native scrolling (touch momentum, scrollbar) is the visitor's own: let it come to rest first
    if (lenis.isScrolling === "native" || (lenis.isScrolling === false && now - lastMove < SETTLE_MS)) return;
    const gliding = lenis.isScrolling === "smooth";

    // where the current glide is heading counts, so a glide about to leave the flight isn't caught
    const at = gliding ? lenis.targetScroll : y;
    let target: number | null = null;
    let span = 1;

    // a stepped rest: on to the next step in the scroll's direction (or out to the next section)
    const steps = armed ? stepped.find((s) => at >= s.from - EDGE && at <= s.to + EDGE) : undefined;
    if (steps && !steps.points.some((c) => Math.abs(y - c) <= EDGE)) {
      const ahead = dir > 0 ? steps.points.find((c) => c > y + EDGE) : [...steps.points].reverse().find((c) => c < y - EDGE);
      target = ahead ?? (dir > 0 ? steps.after : steps.before);
      span = (steps.to - steps.from) / steps.points.length;
    } else if (!steps) {
      if (gliding && !zones.some((z) => at > z.from + EDGE && at < z.to - EDGE)) return;
      const zone = zones.find((z) => y > z.from + EDGE && y < z.to - EDGE);
      if (!zone) return;
      target = dir > 0 ? zone.to : zone.from;
      span = zone.to - zone.from;
    }
    if (target === null) return;
    const share = Math.min(1, Math.abs(target - y) / Math.max(1, span));
    snapping = true;
    armed = false;
    lenis.scrollTo(target, {
      duration: MIN_S + (MAX_S - MIN_S) * share,
      // already moving: carry on from the glide; from rest: ease in as well
      easing: gliding ? easeOutCubic : easeInOutCubic,
      onComplete: () => {
        snapping = false;
        prevScroll = lenis.scroll;
      },
    });
  };

  measure();
  gsap.ticker.add(tick);
  window.addEventListener("resize", measure);
  const off = useScene.subscribe((s, prev) => {
    if (s.anchors !== prev.anchors) measure();
  });

  return () => {
    gsap.ticker.remove(tick);
    offVirtual();
    off();
    window.removeEventListener("resize", measure);
    window.removeEventListener("touchstart", onTouchStart);
    window.removeEventListener("touchend", onTouchEnd);
    window.removeEventListener("touchcancel", onTouchEnd);
    window.removeEventListener("keydown", onKey);
  };
}
