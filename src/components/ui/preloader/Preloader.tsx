import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useScene } from "@/state/sceneStore";
import { isRepeatVisit } from "@/utils/visited";

/** Shortest time on screen, so a cached load doesn't flash it */
const MIN_MS = 600;
/** Longest wait: past this the page is revealed anyway, so a slow network can't trap visitors */
const MAX_MS = 8000;
/** Later visits show no loading screen, but still wait (this long at most) for the desk, so it
 *  arrives with the text instead of popping in behind it */
const REPEAT_MAX_MS = 3000;
/** The loading screen's fade out; the page's entrance starts with it */
const FADE_S = 0.9;

const noSubscribe = () => () => {};
const serverValue = () => false;

/**
 * First-visit loading screen (fix.md 2.1). It stays up until the 3D scene is ready (every
 * model loaded and every shader compiled, see Scene's ReadyGate), for at least MIN_MS and at
 * most MAX_MS. The bar follows the real asset progress. On exit it fades out, and the page is
 * marked revealed as the fade begins, so the desk (its camera settling, see Scene's Rig), the
 * hero text and the navbar come in through it: one continuous reveal, not a curtain lifting off
 * a finished page.
 * Later visits in the session show no loading screen: the page waits for the desk (at most
 * REPEAT_MAX_MS) and then reveals it all together, the desk fading in as the text enters.
 */
export default function Preloader() {
  const containerRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const repeatVisit = useSyncExternalStore(noSubscribe, isRepeatVisit, serverValue);
  const ready = useScene((s) => s.ready);
  const progress = useScene((s) => s.progress);
  // the desk won't arrive (no WebGL, or it failed): nothing left to wait for
  const failed = useScene((s) => s.sceneError !== null);
  const [minShown, setMinShown] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [done, setDone] = useState(false);

  // Later visits: no loading screen, but the reveal still waits for the desk
  useEffect(() => {
    if (!repeatVisit) return;
    if (ready || failed) {
      useScene.getState().set({ revealed: true });
      return;
    }
    const max = setTimeout(() => useScene.getState().set({ revealed: true }), REPEAT_MAX_MS);
    return () => clearTimeout(max);
  }, [repeatVisit, ready, failed]);

  useEffect(() => {
    if (repeatVisit) return;
    const min = setTimeout(() => setMinShown(true), MIN_MS);
    const max = setTimeout(() => setTimedOut(true), MAX_MS);
    return () => {
      clearTimeout(min);
      clearTimeout(max);
    };
  }, [repeatVisit]);

  const exit = !repeatVisit && (((ready || failed) && minShown) || timedOut);

  useGSAP(
    () => {
      if (!exit || !containerRef.current) return;
      const tl = gsap.timeline({
        onComplete: () => {
          try {
            sessionStorage.setItem("hasVisited", "true");
          } catch {
            // storage blocked: the next visit shows the preloader again
          }
          setDone(true);
        },
      });
      tl.set(barRef.current, { transition: "none" }) // the CSS width easing would fight the tween
        .to(barRef.current, { width: "100%", duration: 0.25, ease: "power2.out" })
        // the page's entrance starts as the loading screen begins to fade
        .call(() => useScene.getState().set({ revealed: true }), undefined, "+=0.05")
        .to(containerRef.current, { opacity: 0, duration: FADE_S, ease: "power2.inOut" }, "<");
    },
    { dependencies: [exit], scope: containerRef },
  );

  if (repeatVisit || done) return null;

  return (
    <div
      ref={containerRef}
      // `.preloader`: hidden before first paint on later visits (index.html), so the prerendered copy
      // doesn't flash up until the page's script removes it
      className="preloader fixed inset-0 z-[100] flex flex-col items-center justify-center bg-canvas text-white"
    >
      <div className="w-full max-w-md px-8 flex flex-col gap-6">
        <div className="flex items-end justify-between font-mono text-xs text-white/50">
          <span>Loading the desk</span>
          <span className="tabular-nums">{Math.round(progress)}%</span>
        </div>

        <div className="h-[2px] w-full bg-white/10 relative overflow-hidden">
          <div
            ref={barRef}
            // real asset progress (a sliver until the 3D chunk starts loading); GSAP fills it on exit
            style={{ width: `${Math.max(progress, 4)}%` }}
            className="absolute top-0 left-0 h-full bg-white transition-[width] duration-300 ease-out"
          ></div>
        </div>
      </div>
    </div>
  );
}
