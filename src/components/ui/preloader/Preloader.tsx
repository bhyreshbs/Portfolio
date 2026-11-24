import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useScene } from "@/state/sceneStore";
import { isRepeatVisit } from "@/utils/visited";

/** Shortest time on screen, so a cached load doesn't flash it */
const MIN_MS = 600;
/** Longest wait: past this the page is revealed anyway, so a slow network can't trap visitors */
const MAX_MS = 8000;

const noSubscribe = () => () => {};
const serverValue = () => false;

/**
 * First-visit loading screen (fix.md 2.1). It stays up until the 3D scene is ready (every
 * model loaded and every shader compiled, see Scene's ReadyGate), for at least MIN_MS and at
 * most MAX_MS. The bar follows the real asset progress. On exit it slides away and marks the
 * page revealed, which starts the entrance animations (hero text, nav, rail, camera intro).
 * Later visits in the session show no preloader; the page is revealed at once and the scene
 * fades in when ready.
 */
export default function Preloader() {
  const containerRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const repeatVisit = useSyncExternalStore(noSubscribe, isRepeatVisit, serverValue);
  const ready = useScene((s) => s.ready);
  const progress = useScene((s) => s.progress);
  const [minShown, setMinShown] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [done, setDone] = useState(false);

  // Later visits: nothing to wait behind
  useEffect(() => {
    if (repeatVisit) useScene.getState().set({ revealed: true });
  }, [repeatVisit]);

  useEffect(() => {
    if (repeatVisit) return;
    const min = setTimeout(() => setMinShown(true), MIN_MS);
    const max = setTimeout(() => setTimedOut(true), MAX_MS);
    return () => {
      clearTimeout(min);
      clearTimeout(max);
    };
  }, [repeatVisit]);

  const exit = !repeatVisit && ((ready && minShown) || timedOut);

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
          useScene.getState().set({ revealed: true });
          setDone(true);
        },
      });
      tl.set(barRef.current, { transition: "none" }) // the CSS width easing would fight the tween
        .to(barRef.current, { width: "100%", duration: 0.25, ease: "power2.out" })
        // Slide the entire preloader up and out
        .to(containerRef.current, { yPercent: -100, duration: 0.8, ease: "power4.inOut" }, "+=0.1");
    },
    { dependencies: [exit], scope: containerRef },
  );

  if (repeatVisit || done) return null;

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-canvas text-white"
    >
      <div className="w-full max-w-md px-8 flex flex-col gap-6">
        <div className="flex justify-between items-end font-mono text-xs text-white/50 tracking-widest">
          <span>INITIALIZING SEQUENCE...</span>
          <span>v2.0.26</span>
        </div>

        <div className="h-[2px] w-full bg-white/10 relative overflow-hidden">
          <div
            ref={barRef}
            // real asset progress (a sliver until the 3D chunk starts loading); GSAP fills it on exit
            style={{ width: `${Math.max(progress, 4)}%` }}
            className="absolute top-0 left-0 h-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.8)] transition-[width] duration-300 ease-out"
          ></div>
        </div>
      </div>

      {/* Background Grid for Preloader */}
      <div className="absolute inset-0 pointer-events-none opacity-5 bg-[linear-gradient(to_right,rgb(var(--fg))_1px,transparent_1px),linear-gradient(to_bottom,rgb(var(--fg))_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_60%_at_50%_50%,#000_70%,transparent_100%)]"></div>
    </div>
  );
}
