/**
 * Performance tiers — one effects budget per class of machine.
 *
 *   high    discrete / modern GPUs: every effect (cursor glow, grain, conic ring,
 *           5 animated aurora layers, 3D card tilt, full backdrop blur)
 *   medium  integrated GPUs, laptops, phones: lighter blur, 3 aurora layers, no grain /
 *           conic ring / cursor glow / tilt
 *   low     software rendering, weak or data-saver devices, reduced motion: no backdrop
 *           blur, static background, no floating/spotlight/smooth-scroll effects
 *
 * How the tier is chosen (first match wins):
 *   1. the visitor's own choice (footer switch, stored)           → exactly that tier
 *   2. a fresh stored result from a previous visit (7 days)
 *   3. hard signals: reduced-motion, data-saver, ≤2 GB RAM, ≤2 cores        → low
 *   4. the GPU itself: software/legacy renderer → low; integrated → medium;
 *      discrete/Apple Silicon → high; unknown → medium
 *   5. modifiers: touch/mobile caps at medium; a 4K-class canvas on a non-high GPU → down one
 *   6. a runtime frame-time monitor, once the 3D scene is ready, steps the tier down if the
 *      page really stutters (two bad windows in a row) and back up, never above step 4-5's
 *      hardware result, if the scene draws smoothly (two good drawing windows in a row)
 *
 * The tier is exposed as `html[data-tier="full" | "mid" | "lite"]` so CSS can adapt too.
 */

import { useEffect, useSyncExternalStore } from "react";
import { renderStats, useScene } from "@/state/sceneStore";

export type PerfTier = "high" | "medium" | "low";
export type PerfPreference = PerfTier | "auto";

const AUTO_KEY = "perf-auto"; // "tier|timestamp|cap"
const PREF_KEY = "perf-pref";
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ORDER: PerfTier[] = ["low", "medium", "high"];

// Server render and the first client render both use "high", so markup always matches.
let tier: PerfTier = "high";
let preference: PerfPreference = "auto";
// Best tier the hardware supports (steps 3-5); the monitor never upgrades past it
let cap: PerfTier = "high";
let initialised = false;
const listeners = new Set<() => void>();

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const emit = () => listeners.forEach((l) => l());

function apply(next: PerfTier) {
  tier = next;
  document.documentElement.dataset.tier = next === "low" ? "lite" : next === "medium" ? "mid" : "full";
  useScene.setState({ tier: next }); // the shared store mirrors the tier for the scene
  emit();
}

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    // storage blocked — fine, we just won't persist
  }
};
const down = (t: PerfTier): PerfTier => ORDER[Math.max(0, ORDER.indexOf(t) - 1)];
const up = (t: PerfTier): PerfTier => ORDER[Math.min(ORDER.length - 1, ORDER.indexOf(t) + 1)];
const rank = (t: PerfTier) => ORDER.indexOf(t);
const isTier = (v: unknown): v is PerfTier => v === "high" || v === "medium" || v === "low";

// ───────────────────────── GPU / device classification ─────────────────────────

function gpuTier(): PerfTier | null {
  try {
    const canvas = document.createElement("canvas");
    // failIfMajorPerformanceCaveat: the browser returns null instead of a software rasteriser
    const gl = (canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: true }) ||
      canvas.getContext("webgl", { failIfMajorPerformanceCaveat: true })) as WebGLRenderingContext | null;
    if (!gl) return "low";

    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext(); // free the context immediately

    const r = renderer.toLowerCase();
    if (/swiftshader|llvmpipe|softpipe|software|microsoft basic|mesa offscreen|virgl/.test(r)) return "low";
    if (/mali-[2-4]\d\d|mali-t|adreno \(tm\) [2-4]\d\d|adreno[ _-]?[2-4]\d\d\b|powervr|videocore|intel.*(hd graphics [2-5]\d{3}|gma)/.test(r)) return "low";
    if (/geforce|rtx|gtx|quadro|nvidia|radeon (rx|pro)|radeon\(tm\) (rx|pro)|arc\(tm\)? ?[ab]\d|apple m\d|apple gpu.*(pro|max|ultra)/.test(r))
      // GT/MX-class NVIDIA cards are entry level
      return /geforce (gt|mx) ?\d|gt ?\d{3}\b|mx ?\d{2,3}\b/.test(r) ? "medium" : "high";
    if (/intel|iris|uhd|radeon.*graphics|radeon vega|amd radeon\(tm\) graphics|apple|mali-g|adreno|immortalis|xclipse/.test(r)) return "medium";
    return null; // unknown
  } catch {
    return null;
  }
}

function detect(): PerfTier {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };

  // Hard signals
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return "low";
  if (nav.connection?.saveData) return "low";
  if (nav.deviceMemory !== undefined && nav.deviceMemory <= 2) return "low";
  if (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) return "low";

  let t: PerfTier = gpuTier() ?? "medium";

  // Phones/tablets never get the desktop-class budget
  if (window.matchMedia("(pointer: coarse)").matches && t === "high") t = "medium";
  // Older/mid devices: a weak CPU also caps the tier
  if (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4 && t === "high") t = "medium";
  // A 4K-class canvas is a lot of pixels for anything that isn't a discrete GPU
  const pixels = screen.width * screen.height * (window.devicePixelRatio || 1) ** 2;
  if (pixels > 8_000_000 && t !== "high") t = down(t);

  return t;
}

// ───────────────────────── Runtime frame-time monitor ─────────────────────────

const WINDOW = 90; // frames per judgement
const BAD_MS = 32; // average frame time worse than ~31 fps
const GOOD_MS = 20; // average better than 50 fps
const START_AFTER_READY_MS = 1500; // let the reveal and the camera intro settle first
const WATCH_MS = 25_000;
const MAX_CHANGES = 3; // stops a device that sits on the boundary from flip-flopping
let monitorRun = 0;

/**
 * Samples real frame times for ~25 s, starting 1.5 s after the 3D scene is ready (fix.md 2.2):
 * before that, model loading and shader compiling made healthy GPUs look slow, which is how
 * the Iris Xe got demoted to "lite". Two bad 90-frame windows in a row step the tier down;
 * two good windows in a row, in which the scene was actually drawing, step it back up to at
 * most the hardware cap. Frames while the tab is hidden, and stalls from tab switches, are
 * ignored.
 */
function startMonitor() {
  const run = ++monitorRun;
  const begin = () => window.setTimeout(() => run === monitorRun && requestAnimationFrame(tick), START_AFTER_READY_MS);
  if (useScene.getState().ready) begin();
  else {
    const off = useScene.subscribe((s) => {
      if (!s.ready) return;
      off();
      begin();
    });
  }

  let started = 0;
  let last = 0;
  let frames: number[] = [];
  let drawnAtWindowStart = renderStats.frames;
  let bad = 0;
  let good = 0;
  let changes = 0;

  const change = (next: PerfTier) => {
    changes++;
    bad = good = 0;
    write(AUTO_KEY, `${next}|${Date.now()}|${cap}`);
    apply(next);
  };

  function tick(now: number) {
    if (run !== monitorRun || preference !== "auto" || changes >= MAX_CHANGES) return;
    if (!started) started = now;
    if (now - started > WATCH_MS) return;
    if (last && !document.hidden) {
      const dt = now - last;
      if (dt < 250) frames.push(dt); // ignore stalls from tab switches
    }
    last = now;

    if (frames.length >= WINDOW) {
      const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
      // the scene drew in most of these frames (on-demand rendering idles otherwise)
      const drawing = renderStats.frames - drawnAtWindowStart >= frames.length * 0.8;
      frames = [];
      drawnAtWindowStart = renderStats.frames;
      if (avg > BAD_MS) {
        good = 0;
        if (++bad >= 2 && tier !== "low") change(down(tier));
      } else if (drawing && avg < GOOD_MS) {
        bad = 0;
        if (++good >= 2 && rank(tier) < rank(cap)) change(up(tier));
      } else {
        // an idle or middling window breaks either run
        bad = good = 0;
      }
    }
    requestAnimationFrame(tick);
  }
}

// ───────────────────────── Public API ─────────────────────────

function init() {
  if (initialised || typeof window === "undefined") return;
  initialised = true;

  const pref = read(PREF_KEY) as PerfPreference | null;
  if (pref === "high" || pref === "medium" || pref === "low") {
    preference = pref;
    apply(pref);
    return;
  }

  // Dev/testing override: ?perf=low|medium|high
  const q = new URLSearchParams(location.search).get("perf");
  if (q === "high" || q === "medium" || q === "low") {
    apply(q);
    return;
  }

  const [stored, ts, storedCap] = (read(AUTO_KEY) ?? "").split("|");
  if (isTier(stored) && isTier(storedCap) && Date.now() - Number(ts) < TTL_MS) {
    // a previous visit's result, possibly stepped down by the monitor; the cap allows stepping back up
    cap = storedCap;
    apply(stored);
  } else {
    // nothing stored yet (or the older "tier|timestamp" format, which had no cap): detect again
    cap = detect();
    write(AUTO_KEY, `${cap}|${Date.now()}|${cap}`);
    apply(cap);
  }
  startMonitor();
}

/** Choose a tier manually, or "auto" to detect again. */
export function setPerfPreference(next: PerfPreference) {
  preference = next;
  if (next === "auto") {
    write(PREF_KEY, null);
    cap = detect();
    write(AUTO_KEY, `${cap}|${Date.now()}|${cap}`);
    apply(cap);
    startMonitor();
  } else {
    monitorRun++; // a manual choice stops any running monitor
    write(PREF_KEY, next);
    apply(next);
  }
  emit();
}

export function usePerfPreference(): PerfPreference {
  return useSyncExternalStore(subscribe, () => preference, () => "auto");
}

/** Current tier. Starts as "high" (matches the server), then settles after mount. */
export function usePerfTier(): PerfTier {
  useEffect(init, []);
  return useScene((s) => s.tier);
}

/** Back-compat helper: true only on the lowest tier. */
export function useLowEnd(): boolean {
  return usePerfTier() === "low";
}
