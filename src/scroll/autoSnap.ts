import gsap from "gsap";
import type Lenis from "lenis";
import { cameraJump, useScene } from "@/state/sceneStore";
import { ensureMeasured, travelInto } from "@/utils/scenePath";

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
 * Any input during that scroll (wheel, touch, keys) cancels it at once and hands back control.
 * Navigation jumps (navbar) land on a rest, so they never trigger it.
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

export function setupAutoSnap(lenis: Lenis) {
  let zones: Zone[] = [];
  let dir = 1; // direction of the visitor's latest scrolling: 1 down, -1 up
  let lastInput = 0; // performance.now() of the last wheel, touch or key input
  let lastMove = 0; // of the last change in scroll position not caused by a snap
  let prevScroll = lenis.scroll;
  let snapping = false;
  let touching = false;

  const measure = () => {
    ensureMeasured();
    zones = [];
    if (window.innerWidth < 768) return;
    const { anchors } = useScene.getState();
    const vh = window.innerHeight;
    const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-stop]"));
    for (let k = 0; k + 1 < anchors.length; k++) {
      const next = anchors[k + 1];
      // a rest lasts as long as its section is taller than the screen, and ends where the next flight begins
      const restEnd = Math.min(anchors[k] + Math.max(0, (sections[k]?.offsetHeight ?? vh) - vh), next - travelInto(anchors, k + 1, vh));
      if (next - restEnd > EDGE * 2) zones.push({ from: restEnd, to: next });
    }
  };

  const cancel = () => {
    if (!snapping) return;
    snapping = false;
    // stop where it is; the visitor's own input carries on from here
    lenis.scrollTo(lenis.animatedScroll, { immediate: true, force: true });
  };

  const onInput = (deltaY: number) => {
    lastInput = performance.now();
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
  // Page keys scroll through Lenis too. The browser's own key scrolling didn't reach the page from
  // several sections (it was swallowed before it got to the viewport), and going through Lenis
  // keeps keys, wheel and snapping on one smooth path. Keys meant for a control are left alone.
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
    if (snapping || touching || !zones.length) return;
    if (cameraJump.pending || cameraJump.active) return;
    if (now - lastInput < SETTLE_MS) return;
    // native scrolling (touch momentum, scrollbar) is the visitor's own: let it come to rest first
    if (lenis.isScrolling === "native" || (lenis.isScrolling === false && now - lastMove < SETTLE_MS)) return;
    const gliding = lenis.isScrolling === "smooth";

    // where the current glide is heading counts, so a glide about to leave the flight isn't caught
    const at = gliding ? lenis.targetScroll : y;
    if (gliding && !zones.some((z) => at > z.from + EDGE && at < z.to - EDGE)) return;
    const zone = zones.find((z) => y > z.from + EDGE && y < z.to - EDGE);
    if (!zone) return;
    const target = dir > 0 ? zone.to : zone.from;
    const share = Math.abs(target - y) / Math.max(1, zone.to - zone.from);
    snapping = true;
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
