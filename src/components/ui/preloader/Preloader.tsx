import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import gsap from "gsap";
import { useScene } from "@/state/sceneStore";
import { isRepeatVisit } from "@/utils/visited";
import { cn } from "@/utils/cn";
import { chargeLevel, chargeStart, chargeStop, setSoundOn, soundOn, subscribeSound, unlockSound } from "@/audio/introSound";

/** Shortest time on screen, so a cached load doesn't flash it */
const MIN_MS = 600;
/** Longest wait for the desk: past this the page is revealed anyway, so a slow network can't trap visitors */
const MAX_MS = 8000;
/** Later visits show no loading screen, but still wait (this long at most) for the desk, so it
 *  arrives with the text instead of popping in behind it */
const REPEAT_MAX_MS = 3000;
/** How long the visitor holds to enter, and how fast the ring drains when they let go too soon */
const HOLD_MS = 1100;
const DRAIN_MS = 450;
/** The loading screen's fade out without the build intro; the page's entrance starts with it */
const FADE_S = 0.9;

// The ring: radius and circumference in the SVG's 120 x 120 box
const R = 54;
const C = 2 * Math.PI * R;

const noSubscribe = () => () => {};
const serverValue = () => false;
const serverSound = () => true;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

type Exit = "build" | "plain";

/**
 * First-visit gate. While the desk loads, a ring around the logo follows the real asset progress.
 * Once the scene is ready (every model loaded, every shader compiled, and the build intro
 * prepared, see workbench/construct.tsx) it asks the visitor to hold to enter: mouse, touch, Space
 * or Enter fill the ring, letting go drains it. A full ring starts the build intro, which reveals
 * the page itself when the room is nearly built. Esc skips the build and reveals the page at once.
 * If the build intro can't play (lite tier, reduced motion, a failure) the hold still enters, with
 * the plain fade instead. If the desk fails or is too slow (MAX_MS) the page is revealed without
 * waiting for anyone.
 * Holding fills out a soft swell and the build has its own sound (audio/introSound.ts); the gate's "Sound"
 * toggle turns it all off, remembered for later visits.
 * Later visits in the session show no loading screen: the page waits for the desk (at most
 * REPEAT_MAX_MS) and then reveals it all together, the desk fading in as the text enters.
 */
export default function Preloader() {
  const containerRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLButtonElement>(null);
  const holdArcRef = useRef<SVGCircleElement>(null);
  const repeatVisit = useSyncExternalStore(noSubscribe, isRepeatVisit, serverValue);
  const ready = useScene((s) => s.ready);
  const progress = useScene((s) => s.progress);
  const build = useScene((s) => s.build);
  // the desk won't arrive (no WebGL, or it failed): nothing left to wait for
  const failed = useScene((s) => s.sceneError !== null);
  const [minShown, setMinShown] = useState(false);
  const [exit, setExit] = useState<Exit | null>(null);
  const [done, setDone] = useState(false);
  const sound = useSyncExternalStore(subscribeSound, soundOn, serverSound);
  const soundRef = useRef<HTMLButtonElement>(null);
  // start and stop holding, set up while the gate is open (see the hold effect)
  const holdControls = useRef({ start: () => {}, stop: () => {} });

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

  // Nothing to hold for: the desk failed (once the gate has shown a moment), or is too slow (MAX_MS)
  useEffect(() => {
    if (repeatVisit) return;
    let shown = false;
    const leave = () => setExit((e) => e ?? "plain");
    const min = setTimeout(() => {
      shown = true;
      setMinShown(true);
      if (useScene.getState().sceneError) leave();
    }, MIN_MS);
    const max = setTimeout(() => {
      if (!useScene.getState().ready) leave();
    }, MAX_MS);
    const unsubscribe = useScene.subscribe((s) => {
      if (shown && s.sceneError) leave();
    });
    return () => {
      clearTimeout(min);
      clearTimeout(max);
      unsubscribe();
    };
  }, [repeatVisit]);

  const canEnter = !repeatVisit && exit === null && ready && !failed && minShown && build !== "preparing";

  // Hold to enter: a rAF loop fills the ring while held and drains it when let go
  useEffect(() => {
    if (!canEnter) return;
    const ring = { held: false, value: 0, last: 0, raf: 0 };
    const draw = () => holdArcRef.current?.style.setProperty("stroke-dashoffset", String(C * (1 - ring.value)));
    const tick = (now: number) => {
      const dt = now - ring.last;
      ring.last = now;
      ring.value = clamp01(ring.value + (ring.held ? dt / HOLD_MS : -dt / DRAIN_MS));
      draw();
      chargeLevel(ring.value);
      if (ring.value >= 1) {
        ring.raf = 0;
        setExit(useScene.getState().build === "ready" ? "build" : "plain");
        return;
      }
      ring.raf = ring.held || ring.value > 0 ? requestAnimationFrame(tick) : 0;
    };
    const start = () => {
      // inside the press: the browser allows sound from here on
      unlockSound();
      chargeStart();
      ring.held = true;
      if (!ring.raf) {
        ring.last = performance.now();
        ring.raf = requestAnimationFrame(tick);
      }
    };
    const stop = () => {
      if (ring.held && ring.value < 1) chargeStop();
      ring.held = false;
    };
    holdControls.current = { start, stop };
    const isHoldKey = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target === soundRef.current && isHoldKey(e)) return; // the sound toggle has focus: let it click
      if (isHoldKey(e)) {
        // the page underneath would scroll on Space
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) start();
      } else if (e.key === "Escape") {
        setExit("plain");
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (!isHoldKey(e) || e.target === soundRef.current) return;
      // a focused ring button would take Space's keyup as a click
      e.preventDefault();
      e.stopPropagation();
      stop();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("keyup", onKeyUp, { capture: true });
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
    return () => {
      cancelAnimationFrame(ring.raf);
      holdControls.current = { start: () => {}, stop: () => {} };
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("keyup", onKeyUp, { capture: true });
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", stop);
    };
  }, [canEnter]);

  // Leaving: into the build intro (the scene reveals the page later), or a plain fade into the page
  useEffect(() => {
    if (!exit || !containerRef.current) return;
    const finish = () => {
      try {
        sessionStorage.setItem("hasVisited", "true");
      } catch {
        // storage blocked: the next visit shows the gate again
      }
      setDone(true);
    };
    const tl = gsap.timeline({ onComplete: finish });
    if (exit === "build") {
      useScene.getState().set({ build: "playing" });
      tl.to(ringRef.current, { scale: 1.3, opacity: 0, duration: 0.7, ease: "power2.out" }).to(
        containerRef.current,
        { opacity: 0, duration: 0.8, ease: "power2.inOut" },
        0.1,
      );
    } else {
      chargeStop();
      // the page's entrance starts as the loading screen begins to fade
      tl.call(() => useScene.getState().set({ revealed: true }), undefined, 0.05).to(
        containerRef.current,
        { opacity: 0, duration: FADE_S, ease: "power2.inOut" },
        "<",
      );
    }
    return () => {
      tl.kill();
    };
  }, [exit]);

  if (repeatVisit || done) return null;

  return (
    <div
      ref={containerRef}
      // `.preloader`: hidden before first paint on later visits (index.html), so the prerendered copy
      // doesn't flash up until the page's script removes it
      className={cn(
        "preloader fixed inset-0 z-[100] flex items-center justify-center bg-canvas text-white select-none touch-none",
        exit && "pointer-events-none",
      )}
      // hold anywhere on the screen, not only on the ring
      onPointerDown={(e) => {
        if (e.button === 0) holdControls.current.start();
      }}
      onContextMenu={(e) => e.preventDefault()} // a long press on a tablet would open the menu
    >
      <div className="flex flex-col items-center gap-7">
        <button
          ref={ringRef}
          type="button"
          tabIndex={canEnter ? 0 : -1}
          aria-disabled={!canEnter}
          aria-label="Hold to enter the site"
          // assistive technology activates with a plain click (detail 0): enter at once
          onClick={(e) => {
            if (canEnter && e.detail === 0) setExit(build === "ready" ? "build" : "plain");
          }}
          className="relative h-[120px] w-[120px] cursor-default rounded-full outline-none focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-white/40"
        >
          <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90" aria-hidden>
            {/* colours from globals.css (--gate-*): white by night, ink by day */}
            <circle cx="60" cy="60" r={R} fill="none" strokeWidth="1" style={{ stroke: "rgb(var(--gate-ink) / var(--gate-track))" }} />
            {/* load progress (a sliver until the 3D chunk starts loading), gone once the gate opens */}
            <circle
              cx="60"
              cy="60"
              r={R}
              fill="none"
              strokeWidth="1.5"
              style={{ stroke: "rgb(var(--gate-ink) / var(--gate-load))" }}
              strokeDasharray={C}
              strokeDashoffset={C * (1 - Math.max(progress, 4) / 100)}
              className={cn("transition-[stroke-dashoffset,opacity] duration-300 ease-out", canEnter || exit ? "opacity-0" : "opacity-100")}
            />
            {/* the hold, drawn by the hold loop (React never changes its offset after the first render) */}
            <circle
              ref={holdArcRef}
              cx="60"
              cy="60"
              r={R}
              fill="none"
              strokeWidth="2"
              strokeDasharray={C}
              style={{ stroke: "rgb(var(--gate-ink))", strokeDashoffset: C }}
            />
          </svg>
          {/* the mark (a white PNG) as a mask, filled with the gate's ink: white by night, dark by day */}
          <span
            aria-hidden
            className={cn(
              "absolute inset-0 m-auto h-9 w-9 transition-opacity duration-500",
              canEnter || exit ? "opacity-90" : "opacity-40",
            )}
            style={{
              backgroundColor: "rgb(var(--gate-ink))",
              mask: "url(/media/logo-mark.png) center / contain no-repeat",
              WebkitMask: "url(/media/logo-mark.png) center / contain no-repeat",
            }}
          />
        </button>
        <div className="flex flex-col items-center gap-2 font-mono text-xs">
          <span aria-live="polite" className="text-white/70 tabular-nums">
            {canEnter || exit ? "Hold to enter" : `Loading the desk ${Math.round(progress)}%`}
          </span>
          <span className={cn("text-white/35 transition-opacity duration-500", canEnter ? "opacity-100" : "opacity-0")}>
            {/* keys only exist on a keyboard: touch screens get their own wording (and a Skip button below) */}
            <span className="[@media(pointer:coarse)]:hidden">
              {build === "ready" ? "Press and hold, or hold Space. Esc skips the intro." : "Press and hold, or hold Space."}
            </span>
            <span className="hidden [@media(pointer:coarse)]:inline">Touch and hold the ring</span>
          </span>
          <button
            ref={soundRef}
            type="button"
            aria-pressed={sound}
            // not part of the hold
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setSoundOn(!sound)}
            className={cn(
              "mt-3 text-white/35 transition-[color,opacity] duration-500 hover:text-white/70 focus-visible:text-white/70 outline-none",
              canEnter ? "opacity-100" : "pointer-events-none opacity-0",
            )}
          >
            {sound ? "Sound on" : "Sound off"}
          </button>
          {build === "ready" && (
            <button
              type="button"
              // not part of the hold; touch screens have no Esc key
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setExit("plain")}
              className={cn(
                "hidden text-white/35 transition-[color,opacity] duration-500 hover:text-white/70 focus-visible:text-white/70 outline-none [@media(pointer:coarse)]:block",
                canEnter ? "opacity-100" : "pointer-events-none opacity-0",
              )}
            >
              Skip intro
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
