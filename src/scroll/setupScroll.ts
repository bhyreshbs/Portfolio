import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { scrollRef, useScene, type StopId } from "@/state/sceneStore";
import { setLenis } from "@/utils/lenis";
import { ensureMeasured } from "@/utils/scenePath";
import { setupShotText } from "@/scroll/shotText";
import { setupAutoSnap } from "@/scroll/autoSnap";

gsap.registerPlugin(ScrollTrigger);

/**
 * Scroll for the whole page (fix.md 1.5): Lenis smooths the wheel, GSAP ScrollTrigger tracks
 * the sections and the scroll position. `smooth` is off on the low tier (which includes
 * prefers-reduced-motion): native scrolling, ScrollTrigger still tracks it.
 * Returns a cleanup that undoes everything it set up.
 */
export function setupScroll(smooth: boolean) {
  let lenis: Lenis | null = null;
  let tick: ((time: number) => void) | null = null;

  if (smooth) {
    lenis = new Lenis({
      // Proportional smoothing (each frame closes 10% of the gap to the target): follows the
      // wheel at once and settles quickly, at any frame rate. A fixed-duration glide stacked
      // on top of the camera's own easing and left the desk trailing the wheel.
      lerp: 0.1,
      orientation: "vertical",
      gestureOrientation: "vertical",
      smoothWheel: true,
      wheelMultiplier: 1,
      touchMultiplier: 2,
    });
    lenis.on("scroll", ScrollTrigger.update);
    // One clock for both: Lenis advances on GSAP's ticker (seconds → ms)
    tick = (time) => lenis!.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    setLenis(lenis);
  }

  ensureMeasured();
  const triggers: ScrollTrigger[] = [];

  // One trigger per section: <section data-stop="skills"> sets the current stop
  document.querySelectorAll<HTMLElement>("[data-stop]").forEach((el) => {
    triggers.push(
      ScrollTrigger.create({
        trigger: el,
        start: "top 60%",
        end: "bottom 60%",
        onToggle: (s) => {
          if (s.isActive) useScene.getState().set({ stop: el.dataset.stop as StopId });
        },
      }),
    );
  });

  // The page's scroll position, for the camera path (read per frame, never React state)
  const write = (s: ScrollTrigger) => {
    scrollRef.y = s.scroll();
    scrollRef.progress = s.progress;
    scrollRef.velocity = s.getVelocity();
  };
  const page = ScrollTrigger.create({ start: 0, end: "max", onUpdate: write, onRefresh: write });
  triggers.push(page);
  write(page);

  // section text that holds and focuses with the camera (after `write`, so it starts from the real position)
  const stopShotText = setupShotText();
  // never left stopped part way between two sections (smooth scrolling only: lite keeps plain scroll)
  // (dev only: ?nosnap turns it off, for stepping through a flight frame by frame)
  const noSnap = import.meta.env.DEV && new URLSearchParams(window.location.search).has("nosnap");
  const stopAutoSnap = lenis && !noSnap ? setupAutoSnap(lenis) : null;

  return () => {
    stopShotText();
    stopAutoSnap?.();
    triggers.forEach((t) => t.kill());
    if (tick) gsap.ticker.remove(tick);
    setLenis(null);
    lenis?.destroy();
  };
}
