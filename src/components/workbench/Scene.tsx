import { Suspense, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useProgress } from "@react-three/drei";
import { easing } from "maath";
import type { PerfTier } from "@/utils/lowEnd";
import { pathProgress, stopIds, type StopId } from "@/utils/scenePath";
import { cameraJump, markSceneDirty, renderStats, sceneVersion, scrollRef, useScene } from "@/state/sceneStore";
import { isRepeatVisit } from "@/utils/visited";
import { BakedDesk, LaptopScreen, MonitorScreen, Polaroid, TabletWithPen } from "./objects";
import { ThemeSweepDriver } from "./themeSweep";
import { Construct } from "./construct";
import { CARD, LAPTOP_SCREEN, MONITOR_SCREEN, TABLET_SCREEN } from "./layout";
import { isSideBySide } from "@/utils/layout";

/*
 * React Three Fiber 9.8 (its latest stable) still builds `state.clock` from THREE.Clock, which
 * three r183+ marks deprecated in favour of THREE.Timer, so every page load warns about code
 * that isn't ours. Drop that one message through three's own console hook; everything else
 * three logs passes straight through. Remove once R3F moves to THREE.Timer (v10).
 */
THREE.setConsoleFunction((type, message, ...params) => {
  if (type === "warn" && message.startsWith("THREE.Clock:")) return;
  console[type](message, ...params);
});

type V3 = [number, number, number];
type Pose = { fov: number; pos: V3; look: V3 };

/*
 * One camera pose per stop, for wide screens and for phones. Wide poses leave the left of
 * the frame for the section panel and put the object at about two thirds across; phone
 * poses put the object in the lower half under the text. Derived from the objects' real
 * positions and facing (see objects.tsx), then checked by projecting them to the screen.
 */
const POSES: Record<StopId, { wide: Pose; tall: Pose; parallax: number }> = {
  desk: {
    // the whole desk three-quarter from the front right, from about 1.43 m above the floor (which is
    // at y = -0.75), aimed up the wall so the logo sign above the monitor (y 0.62 to 0.90) is in frame
    // with the desk's front edge; fitFor keeps it clear of the text
    wide: { fov: 34, pos: [1.7, 0.68, 1.85], look: [0.6, 0.3, -0.1] },
    tall: { fov: 52, pos: [0.95, 1.7, 2.7], look: [0.75, 0.35, -0.05] },
    parallax: 1,
  },
  about: {
    // in close on the polaroid, framed for it lifted off the desk toward the camera
    wide: { fov: 30, pos: [0.851, 0.217, 0.474], look: [0.931, 0.065, -0.022] },
    tall: { fov: 50, pos: [0.82, 0.21, 0.4], look: [1.0, 0.12, -0.02] },
    parallax: 0.3,
  },
  skills: {
    // square-on to the laptop screen
    wide: { fov: 30, pos: [1.006, 0.348, 0.499], look: [1.25, 0.282, -0.213] },
    // square-on to the screen from 0.83 m, which fills about 80% of a phone's width
    tall: { fov: 50, pos: [0.971, 0.354, 0.571], look: [1.331, 0.282, -0.174] },
    parallax: 0.4,
  },
  work: {
    // facing the monitor, the way in to the projects
    wide: { fov: 30, pos: [0.686, 0.341, 1.205], look: [0.57, 0.341, -0.106] },
    // level, square-on and far enough back for the whole monitor, centred at 42% of the screen height
    // (between the heading and the body card of the stacked layout)
    tall: { fov: 50, pos: [0.77, 0.27, 1.5], look: [0.77, 0.222, -0.094] },
    parallax: 0.5,
  },
  feedback: {
    // over the tablet, looking down at its page so the writing reads
    wide: { fov: 30, pos: [0.47, 0.5, 0.62], look: [0.3, 0.0, 0.09] },
    // tablet centred at 43% of the screen height, clear of the form card below
    tall: { fov: 50, pos: [0.5, 0.66, 0.58], look: [0.388, -0.023, 0.134] },
    parallax: 0.3,
  },
  contact: {
    // the home view, stepped back and a little higher: the whole desk and the sign again, as a closing shot
    wide: { fov: 34, pos: [1.85, 0.9, 2.15], look: [0.6, 0.3, -0.08] },
    tall: { fov: 50, pos: [0.95, 1.7, 1.9], look: [0.85, 0.3, 0.0] },
    parallax: 0.8,
  },
};
/*
 * Framing against the text column. Each stop has a subject (the object the section is about) as
 * a handful of points in the scene. On side-by-side layouts the poses above put the subject right
 * of the section's panel at 1440 x 900; on narrower or squarer screens the panel takes more of the
 * width and would cover it. Each frame the subject is projected for the stop's pose: if it would
 * reach under the panel, the picture is shifted right (a lens shift, so the angle stays the same)
 * and, only if that isn't enough, zoomed out until it fits between the panel and the right edge.
 * Screens with room to spare get no change.
 */
const vec = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2]);
/** Corners of a flat rectangle (a screen), grown by `grow` for its bezel. */
function rect(center: readonly number[], right: THREE.Vector3, up: THREE.Vector3, w: number, h: number, grow = 1) {
  const c = vec(center);
  const r = right.clone().multiplyScalar((w * grow) / 2);
  const u = up.clone().multiplyScalar((h * grow) / 2);
  return [c.clone().add(r).add(u), c.clone().add(r).sub(u), c.clone().sub(r).add(u), c.clone().sub(r).sub(u)];
}
/** The eight corners of an axis-aligned box. */
function box(min: V3, max: V3) {
  const out: THREE.Vector3[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push(new THREE.Vector3(x, y, z));
  return out;
}
const SUBJECTS: Record<StopId, THREE.Vector3[]> = (() => {
  const Y = new THREE.Vector3(0, 1, 0);
  const lapN = vec(LAPTOP_SCREEN.normal);
  const lapR = new THREE.Vector3().crossVectors(Y, lapN).normalize();
  const lapU = new THREE.Vector3().crossVectors(lapN, lapR).normalize();
  // the laptop's keyboard deck reaches ~22 cm in front of the screen's bottom edge, on the desk
  const deckDir = new THREE.Vector3(lapN.x, 0, lapN.z).normalize().multiplyScalar(0.22);
  const lapScreen = rect(LAPTOP_SCREEN.center, lapR, lapU, LAPTOP_SCREEN.width, LAPTOP_SCREEN.height, 1.08);
  const deck = lapScreen.filter((_, i) => i === 1 || i === 3).map((p) => p.clone().add(deckDir).setY(0.01));
  const monN = vec(MONITOR_SCREEN.normal);
  const monR = new THREE.Vector3().crossVectors(Y, monN).normalize();
  const tabR = vec(TABLET_SCREEN.right);
  const tabU = vec(TABLET_SCREEN.up);
  // everything on the desk, headphones to controller, up to the top of the monitor
  const desk = box([-0.04, 0, -0.28], [1.5, 0.5, 0.24]);
  return {
    desk,
    contact: desk,
    // the polaroid with room for it lifting off the stand toward the camera
    about: box([CARD.center[0] - 0.06, 0.005, CARD.center[2] - 0.03], [CARD.center[0] + 0.06, 0.13, CARD.center[2] + 0.08]),
    skills: [...lapScreen, ...deck],
    work: rect(MONITOR_SCREEN.center, monR, Y, MONITOR_SCREEN.width, MONITOR_SCREEN.height, 1.05),
    feedback: rect(TABLET_SCREEN.center, tabR, tabU, TABLET_SCREEN.width, TABLET_SCREEN.height, 1.14),
  };
})();
// Clear space kept between the panel and the subject, and before the right edge (share of the width)
const FIT_GAP_LEFT = 0.03;
const FIT_GAP_RIGHT = 0.015;

type Fit = { k: number; b: number };
const fitTmp = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), v: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) };
/**
 * How to frame a stop's subject clear of its panel: `k` scales the picture (1 = as posed, below 1
 * zooms out) and `b` shifts it right, in normalised screen units (2 = the full width).
 * `edge` is the panel's right edge as a share of the width.
 */
function fitFor(stop: StopId, pose: Pose, aspect: number, edge: number | undefined, out: Fit): Fit {
  out.k = 1;
  out.b = 0;
  if (edge === undefined) return out;
  const t = fitTmp;
  t.pos.fromArray(pose.pos);
  t.fwd.fromArray(pose.look).sub(t.pos).normalize();
  t.right.crossVectors(t.fwd, t.up).normalize();
  const tanH = Math.tan((pose.fov * Math.PI) / 360) * aspect;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of SUBJECTS[stop]) {
    t.v.copy(p).sub(t.pos);
    const z = t.v.dot(t.fwd);
    if (z <= 0.01) continue;
    const u = t.v.dot(t.right) / (z * tanH);
    lo = Math.min(lo, u);
    hi = Math.max(hi, u);
  }
  const uL = 2 * (edge + FIT_GAP_LEFT) - 1;
  const uR = 1 - 2 * FIT_GAP_RIGHT;
  if (!(lo < uL)) return out;
  // shift right as far as the right edge allows, then zoom out about the right edge for the rest
  const shift = Math.max(0, Math.min(uL - lo, uR - hi));
  const k = lo + shift >= uL ? 1 : (uR - uL) / (uR - lo - shift);
  out.k = k;
  out.b = uR * (1 - k) + k * shift;
  return out;
}

// Where the intro move starts, before settling on the desk pose
const INTRO_FROM: Record<"wide" | "tall", V3> = { wide: [0.75, 1.1, 3.0], tall: [0.92, 2.3, 3.2] };
// The intro move (s): after the preloader, or the longer one while the room builds itself
// (construct.tsx), which starts from rest at the gate, so it eases in as well as out
const INTRO_S = 2.6;
const BUILD_INTRO_S = 4.5;
// Travel between stops rises a little in the middle instead of sliding along the desk: up to 10 cm,
// and less on short moves (a share of the distance), so a close-up to close-up move (About to
// Skills, ~20 cm) doesn't climb above its target and come back down, which read as two moves
const ARC_LIFT = 0.1;
const ARC_LIFT_PER_M = 0.06;
// How long the camera takes to catch up with where the scroll says it should be (seconds).
// Kept short: Lenis already smooths the scroll itself, and two long easings in a row made the
// desk trail the wheel by over a second.
const SMOOTH_TIME = 0.3;
// A navigation jump flies straight to the new stop on a timed path (not the spring above, whose
// step is capped per frame, so a heavy frame slowed it and it lurched to catch up). Longer moves
// take longer, within these bounds (ms), and rise a little in the middle of the flight.
const JUMP_MIN_MS = 900;
const JUMP_MAX_MS = 1500;
const JUMP_MS_PER_M = 260;
const JUMP_LIFT = 0.06;
const JUMP_MAX_LIFT = 0.14;
// A jump whose scroll position hasn't landed within this long is dropped (ms)
const JUMP_PICKUP_MS = 600;

// Dev-only switches from the URL, for checking placement and comparing quality. Never in production.
const DEV_PARAMS = import.meta.env.PROD || typeof window === "undefined" ? null : new URLSearchParams(window.location.search);
// ?aa=0 turns the at-rest anti-aliasing off
const DEV_NO_REST_AA = DEV_PARAMS?.get("aa") === "0";
// ?cam=x,y,z,lookX,lookY,lookZ[,fov] pins the camera
const DEBUG_POSE: number[] | null = (() => {
  const v = DEV_PARAMS?.get("cam")?.split(",").map(Number);
  return v && v.length >= 6 && v.every(Number.isFinite) ? v : null;
})();

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInOutCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
// maath keeps a damped vector's velocity on the vector itself; clearing it restarts from rest
const clearDamp = (v: THREE.Vector3) => delete (v as THREE.Vector3 & { __damp?: unknown }).__damp;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function Rig({ introDelay, still }: { introDelay: number; still: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  const pointer = useRef({ x: 0, y: 0 });
  const look = useRef(new THREE.Vector3());
  const started = useRef<number | null>(null);
  // whether this intro move is the build intro's (BUILD_INTRO_S)
  const building = useRef(false);
  // scratch vectors, reused every frame
  const scratch = useRef({ pos: new THREE.Vector3(), aim: new THREE.Vector3(), b: new THREE.Vector3() });
  // the running navigation flight: where it started, when and for how long
  // the pose's own field of view last frame, before the framing zoom (the flight starts from it)
  const cameraFovBase = useRef(30);
  const flight = useRef({ start: 0, ms: 0, lift: 0, fov: 30, k: 1, b: 0, pos: new THREE.Vector3(), look: new THREE.Vector3() });
  // framing against the panels: each stop's panel right edge (share of the width), and the
  // zoom and shift in use now
  const edges = useRef<Partial<Record<StopId, number>>>({});
  const framing = useRef({ k: 1, b: 0, a: { k: 1, b: 0 } as Fit, c: { k: 1, b: 0 } as Fit });

  useEffect(() => {
    // Side-by-side layouts only (md and up): there the panel sits beside the object
    const measure = () => {
      const out: Partial<Record<StopId, number>> = {};
      if (isSideBySide()) {
        document.querySelectorAll<HTMLElement>("[data-stop]").forEach((section) => {
          const panel = section.querySelector<HTMLElement>("[data-panel]");
          if (!panel) return;
          // the furthest any of its text reaches (the hero name doesn't wrap, so it can overhang)
          let right = panel.getBoundingClientRect().right;
          panel.querySelectorAll("h1, h2, p, dl, ol, ul, form").forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.width > 0) right = Math.max(right, r.right);
          });
          out[section.dataset.stop as StopId] = right / window.innerWidth;
        });
      }
      edges.current = out;
      invalidate();
    };
    measure();
    window.addEventListener("resize", measure);
    void document.fonts?.ready.then(measure);
    return () => window.removeEventListener("resize", measure);
  }, [invalidate]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (e.clientY / window.innerHeight) * 2 - 1;
      invalidate();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [invalidate]);

  useFrame((state, dt) => {
    const { camera, size } = state;
    if (DEBUG_POSE) {
      // dev only: ?cam=x,y,z,lookX,lookY,lookZ[,fov] pins the camera for close-up checks
      const P = DEBUG_POSE;
      const fov = P[6] ?? 30;
      const cam = camera as THREE.PerspectiveCamera;
      cam.position.set(P[0], P[1], P[2]);
      cam.lookAt(P[3], P[4], P[5]);
      if (cam.fov !== fov) {
        cam.fov = fov;
        cam.updateProjectionMatrix();
      }
      return;
    }
    const tmp = scratch.current;
    const shape = size.width / size.height < 0.85 ? "tall" : "wide"; // = isSideBySide() without the width test

    // Where on the path: stop i, and f of the way to stop i + 1
    const ids = stopIds();
    const p = ids.length ? pathProgress() : 0;
    const i = Math.min(Math.floor(p), Math.max(0, ids.length - 1));
    const f = p - i;
    const idA: StopId = ids[i] ?? "desk";
    const idB: StopId = ids[Math.min(i + 1, ids.length - 1)] ?? "desk";
    const A = POSES[idA];
    const B = POSES[idB];
    const a = A[shape];
    const b = B[shape];

    // fromArray, not set(...spread): nothing is allocated per frame (fix.md 2.5)
    tmp.pos.fromArray(a.pos).lerp(tmp.b.fromArray(b.pos), f);
    if (f > 0) {
      const dist = Math.hypot(b.pos[0] - a.pos[0], b.pos[1] - a.pos[1], b.pos[2] - a.pos[2]);
      tmp.pos.y += Math.sin(Math.PI * f) * Math.min(ARC_LIFT, dist * ARC_LIFT_PER_M);
    }
    tmp.aim.fromArray(a.look).lerp(tmp.b.fromArray(b.look), f);

    // Intro: the camera settles onto the desk from higher and further back. It starts once the
    // scene is drawing (ready) and the page is revealed (preloader gone), so it is never spent
    // behind the preloader.
    // With the build intro it starts the moment the visitor enters, as the room starts building.
    if (started.current === null) {
      const { ready, revealed, build } = useScene.getState();
      if (ready && (revealed || build === "playing")) {
        started.current = state.clock.elapsedTime;
        building.current = build === "playing";
      }
    }
    const introT = started.current === null ? 0 : state.clock.elapsedTime - started.current;
    const intro = still
      ? 1
      : started.current === null
        ? 0
        : building.current
          ? easeInOutCubic(clamp01(introT / BUILD_INTRO_S))
          : easeOutCubic(clamp01((introT - introDelay) / INTRO_S));
    tmp.pos.lerp(tmp.b.fromArray(INTRO_FROM[shape]), (1 - intro) * clamp01(1 - p));

    const cam = camera as THREE.PerspectiveCamera;
    let fov = lerp(a.fov, b.fov, f);

    // Keep the subject clear of the text column (see fitFor)
    const fr = framing.current;
    let fitK = 1;
    let fitB = 0;
    if (shape === "wide") {
      const aspect = size.width / size.height;
      fitFor(idA, a, aspect, edges.current[idA], fr.a);
      fitFor(idB, b, aspect, edges.current[idB], fr.c);
      fitK = lerp(fr.a.k, fr.c.k, f);
      fitB = lerp(fr.a.b, fr.c.b, f);
    }

    if (!still) {
      // cursor parallax: a few centimetres at the desk, less in close-ups
      const amount = lerp(A.parallax, B.parallax, f);
      tmp.pos.x += pointer.current.x * 0.05 * amount;
      tmp.pos.y -= pointer.current.y * 0.025 * amount;
    }

    if (look.current.lengthSq() === 0) look.current.copy(tmp.aim);

    // Navigation jump: start the flight once the scroll position has landed on the stop
    const now = performance.now();
    const fl = flight.current;
    if (cameraJump.pending) {
      if (Math.abs(scrollRef.y - cameraJump.y) < 4) {
        cameraJump.pending = false;
        cameraJump.active = !still;
        const d = camera.position.distanceTo(tmp.pos);
        fl.start = now;
        fl.ms = Math.min(JUMP_MAX_MS, Math.max(JUMP_MIN_MS, JUMP_MIN_MS + d * JUMP_MS_PER_M));
        fl.lift = Math.min(JUMP_MAX_LIFT, d * JUMP_LIFT);
        fl.fov = cameraFovBase.current;
        fl.k = fr.k;
        fl.b = fr.b;
        fl.pos.copy(camera.position);
        fl.look.copy(look.current);
      } else if (now - cameraJump.at > JUMP_PICKUP_MS) cameraJump.pending = false;
    }
    if (cameraJump.active) {
      // a scroll of the visitor's own ends the flight; the spring takes over from where it is
      const k = Math.abs(scrollRef.y - cameraJump.y) > 4 ? 1 : clamp01((now - fl.start) / fl.ms);
      if (k < 1) {
        const e = easeInOutCubic(k);
        camera.position.lerpVectors(fl.pos, tmp.pos, e);
        camera.position.y += Math.sin(Math.PI * e) * fl.lift;
        look.current.lerpVectors(fl.look, tmp.aim, e);
        fov = lerp(fl.fov, fov, e);
        fitK = lerp(fl.k, fitK, e);
        fitB = lerp(fl.b, fitB, e);
      } else {
        // land exactly on the pose (the last frame of the flight may have been short of it)
        cameraJump.active = false;
        camera.position.copy(tmp.pos);
        look.current.copy(tmp.aim);
        clearDamp(camera.position);
        clearDamp(look.current);
      }
    }
    // the pose's field of view, widened by the framing zoom, and the framing shift as a film offset
    cameraFovBase.current = fov;
    fr.k = fitK;
    fr.b = fitB;
    const applied = (Math.atan(Math.tan((fov * Math.PI) / 360) / fitK) * 360) / Math.PI;
    const offset = -fitB * (size.width / size.height) * Math.tan((applied * Math.PI) / 360) * cam.getFilmWidth();
    if (Math.abs(cam.fov - applied) > 0.01 || Math.abs(cam.filmOffset - offset) > 0.001) {
      cam.fov = applied;
      cam.filmOffset = offset;
      cam.updateProjectionMatrix();
    }
    if (cameraJump.active) {
      camera.lookAt(look.current);
      state.invalidate();
      return;
    }

    if (still) {
      camera.position.copy(tmp.pos);
      look.current.copy(tmp.aim);
      camera.lookAt(look.current);
      return;
    }
    // Critically damped spring toward the target: velocity carries over between frames, so
    // the camera accelerates and settles like a rig instead of snapping. The time step is
    // capped: after the scene has idled (on-demand rendering) the first frame's delta would
    // otherwise be the whole idle time and the camera would jump.
    const step = Math.min(dt, 1 / 30);
    const moving = easing.damp3(camera.position, tmp.pos, SMOOTH_TIME, step, Infinity, undefined, 1e-4);
    const aiming = easing.damp3(look.current, tmp.aim, SMOOTH_TIME, step, Infinity, undefined, 1e-4);
    camera.lookAt(look.current);

    // On-demand rendering: keep drawing while the camera is settling or the intro is playing
    if (moving || aiming || (started.current !== null && intro < 1)) state.invalidate();
  });
  return null;
}

/*
 * Pixel ratio per tier, fixed for the session. (Switching it at rest to supersample still
 * frames was tried: every switch reallocates the canvas, and that stutter cost more than it
 * bought.) MSAA is on for every tier, so 1.25 on the lite tier is enough for clean edges.
 */
const deviceDpr = () => (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
const DPR: Record<PerfTier, number> = {
  high: Math.min(Math.max(deviceDpr(), 1.5), 2),
  medium: Math.min(Math.max(deviceDpr(), 1.25), 1.5),
  low: 1.25,
};

/**
 * On-demand rendering (fix.md 1.6): draw a frame whenever the scroll position moves or the
 * shared store changes (stops re-measured, skills flag, theme...). It compares positions on
 * GSAP's ticker, which also drives Lenis; ScrollTrigger's velocity keeps its last value once
 * scrolling stops, so testing it would keep the canvas drawing forever.
 */
function Invalidator() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let last = scrollRef.y;
    const onTick = () => {
      if (scrollRef.y === last) return;
      last = scrollRef.y;
      invalidate();
    };
    gsap.ticker.add(onTick);
    const unsubscribe = useScene.subscribe(() => invalidate());
    return () => {
      gsap.ticker.remove(onTick);
      unsubscribe();
    };
  }, [invalidate]);
  return null;
}

/**
 * Loading gate (fix.md 2.1). Mounted inside the scene's Suspense, so it runs once every model
 * has resolved; it also waits for any texture still loading (drei useProgress). Then it
 * compiles every shader asynchronously, and only after that marks the scene ready. Nothing is
 * drawn before `ready` (see SceneRenderer): drawing earlier made three.js compile the same
 * shaders synchronously on first use, which froze the page for ~2 s at load (traced on both
 * GPUs, mostly GetProgramiv waits).
 */
function ReadyGate() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const loading = useProgress((s) => s.active);
  useEffect(() => {
    if (loading) return;
    let live = true;
    let frame = 0;
    gl.compileAsync(scene, camera).then(() => {
      if (!live) return;
      // One hidden warm-up draw (the canvas is still transparent): compileAsync doesn't cover
      // the shadow-map depth shaders, so the first draw still compiles a few. Doing it here
      // keeps that ~100 ms off the frame where the preloader starts sliding away.
      gl.shadowMap.needsUpdate = true;
      gl.render(scene, camera);
      frame = requestAnimationFrame(() => {
        if (!live) return;
        useScene.getState().set({ ready: true, progress: 100 });
        markSceneDirty(); // first shadow map for the real frame
        invalidate();
      });
    });
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [loading, gl, scene, camera, invalidate]);
  return null;
}

/**
 * Publishes the asset loading progress for the preloader's bar (whole percent steps only).
 * drei's progress store is set by three's loading manager, which reports as soon as a loader
 * starts: inside the render of whichever component called useLoader. So it is read by a plain
 * subscription, and passed on in a microtask, after that render (a hook here, or a write to the
 * scene store straight away, updated another component mid-render: React warned in dev).
 */
function LoadProgress() {
  useEffect(() => {
    let queued = false;
    let live = true;
    const publish = () => {
      queued = false;
      const s = useScene.getState();
      if (!live) return;
      const progress = Math.min(Math.floor(useProgress.getState().progress), 99);
      if (!s.ready && progress !== s.progress) s.set({ progress });
    };
    publish();
    const off = useProgress.subscribe(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(publish);
    });
    return () => {
      live = false;
      off();
    };
  }, []);
  return null;
}

/*
 * At-rest anti-aliasing (high and medium tiers: discrete and integrated GPUs). Browsers can't
 * reach DLAA/DLSS, so this does the same idea in WebGL: once the camera and scene have been
 * still for a couple of frames, the scene is drawn 32 more times, each with a sub-pixel camera
 * jitter, and the frames are averaged. The rest image ends up ~32x supersampled: clean edges
 * and stable fine detail (vents, key legends, ribbed metal). It takes about half a second,
 * then the canvas idles. In motion, frames are drawn normally with MSAA, so scrolling costs
 * exactly what it did before. Anything that changes without the camera moving bumps
 * utils/sceneDirty, which restarts the blend so nothing ghosts.
 *
 * Colour: each sample goes to a target flagged as an "XR" target. three applies tone mapping
 * and the sRGB encode per material only for the screen or such a target, so a sample comes out
 * exactly as a direct render would (screens that opt out of tone mapping stay as they are),
 * with the same compiled shaders. Samples are summed and shown by bare shaders with no colour
 * conversion of their own.
 */
const REST_SAMPLES = 32;
// How long the scene must have been unchanged before blending starts. Time, not frames: on a
// fast or high-refresh display a frame count is over in a few milliseconds, so the terminal
// typing (a change every ~60 ms) or the pen writing kept restarting the blend, and the picture
// flipped between a smooth plain frame and a jagged single-sample frame: the whole canvas blinked.
const REST_SETTLE_MS = 350;
// Samples are blended silently (nothing is drawn to the screen) until this many are in. The
// blend's own frames have no MSAA, so a lone sample is aliased; the average of several is not.
const REST_SHOW_FROM = 6;

/** Halton (2, 3) points in [-0.5, 0.5): evenly spread sub-pixel offsets. */
const halton = (i: number, base: number) => {
  let f = 1;
  let r = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    f /= base;
    r += f * (n % base);
  }
  return r;
};
const JITTER: [number, number][] = Array.from({ length: REST_SAMPLES }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);

const QUAD_VERTEX = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const quadMaterial = (blending: THREE.Blending) =>
  new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, weight: { value: 1 } },
    vertexShader: QUAD_VERTEX,
    fragmentShader: "uniform sampler2D map; uniform float weight; varying vec2 vUv; void main() { gl_FragColor = texture2D(map, vUv) * weight; }",
    blending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

class RestAntialiasRenderer {
  private sample = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private sum = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private add = quadMaterial(THREE.AdditiveBlending);
  private copy = quadMaterial(THREE.NoBlending);
  private show = quadMaterial(THREE.NoBlending);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private view = new THREE.Matrix4();
  private proj = new THREE.Matrix4();
  private version = -1;
  private changedAt = 0; // performance.now() of the last change to the camera or scene
  private count = 0;

  private gl: THREE.WebGLRenderer;

  constructor(gl: THREE.WebGLRenderer) {
    this.gl = gl;
    (this.sample as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    this.sample.texture.colorSpace = gl.outputColorSpace;
    this.quad.frustumCulled = false;
  }

  setSize(width: number, height: number, dpr: number) {
    const w = Math.floor(width * dpr);
    const h = Math.floor(height * dpr);
    this.sample.setSize(w, h);
    this.sum.setSize(w, h);
    this.version = -1; // forces a fresh blend
  }

  private drawQuad(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.gl.setRenderTarget(target);
    this.gl.render(this.quad, this.quadCamera);
  }

  /** Draws one frame; returns true while more frames are needed. */
  frame(scene: THREE.Scene, camera: THREE.PerspectiveCamera): boolean {
    const gl = this.gl;
    camera.updateMatrixWorld();
    const moved = !this.view.equals(camera.matrixWorld) || !this.proj.equals(camera.projectionMatrix) || this.version !== sceneVersion();
    if (moved) {
      this.view.copy(camera.matrixWorld);
      this.proj.copy(camera.projectionMatrix);
      this.version = sceneVersion();
      this.changedAt = performance.now();
      this.count = 0;
      gl.render(scene, camera);
      return true; // check again next frame: the camera may have come to rest
    }
    // Calm for a moment first. The plain frame drawn at the last change is still on screen, so
    // nothing is drawn while waiting; just ask for another look.
    if (performance.now() - this.changedAt < REST_SETTLE_MS) return true;
    if (this.count >= REST_SAMPLES) return false; // converged: leave the sharp frame up

    // (shadows: drawn only when the scene changes, see ShadowUpdater, so never per sample)
    const { width, height } = this.sample;
    const jitter = JITTER[this.count];
    camera.setViewOffset(width, height, jitter[0], jitter[1], width, height);
    gl.setRenderTarget(this.sample);
    gl.render(scene, camera);
    camera.clearViewOffset();

    const autoClear = gl.autoClear;
    gl.autoClear = false;
    // The first sample is copied into the sum, the rest are added. (It used to be a clear, then an
    // add: but a clear uses the renderer's clear colour, which three leaves set to the scene's
    // background, so the background colour was summed in too. With the daylight background that
    // made the first shown average ~15% too bright, a white blink every time the camera came to
    // rest, and the settled frame stayed a few percent too light.)
    const into = this.count === 0 ? this.copy : this.add;
    into.uniforms.map.value = this.sample.texture;
    this.drawQuad(into, this.sum);
    this.count++;
    // present only once a handful of samples are averaged (the plain frame stays up until then)
    if (this.count >= REST_SHOW_FROM) {
      this.show.uniforms.map.value = this.sum.texture;
      this.show.uniforms.weight.value = 1 / this.count;
      this.drawQuad(this.show, null);
    } else {
      gl.setRenderTarget(null);
    }
    gl.autoClear = autoClear;
    // clearViewOffset recomputed the projection; keep the "moved" check from seeing a change
    this.proj.copy(camera.projectionMatrix);
    return this.count < REST_SAMPLES;
  }

  dispose() {
    this.sample.dispose();
    this.sum.dispose();
    this.add.dispose();
    this.copy.dispose();
    this.show.dispose();
    this.quad.geometry.dispose();
  }
}

/**
 * Draws the canvas (priority 1: R3F stops its own render). Nothing is drawn until the scene is
 * ready (see ReadyGate). With `restAA` the at-rest anti-aliasing takes over: on every tier but
 * the lite one (fix.md 2.6, F2), since it only costs ~32 extra frames once the camera is still.
 */
function SceneRenderer({ restAA }: { restAA: boolean }) {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const invalidate = useThree((s) => s.invalidate);
  const get = useThree((s) => s.get);
  const renderer = useRef<RestAntialiasRenderer | null>(null);

  useEffect(() => {
    if (!restAA) return;
    const r = new RestAntialiasRenderer(gl);
    const { size: now, viewport } = get();
    r.setSize(now.width, now.height, viewport.dpr);
    renderer.current = r;
    invalidate();
    return () => {
      renderer.current = null;
      r.dispose();
    };
  }, [restAA, gl, get, invalidate]);
  useEffect(() => {
    renderer.current?.setSize(size.width, size.height, dpr);
    invalidate();
  }, [size, dpr, invalidate]);

  useFrame((state) => {
    if (!useScene.getState().ready) return;
    renderStats.frames++;
    const r = renderer.current;
    if (!r) {
      state.gl.render(state.scene, state.camera);
      return;
    }
    if (r.frame(state.scene, state.camera as THREE.PerspectiveCamera)) state.invalidate();
  }, 1);
  return null;
}

/*
 * The scene is baked (scripts/assets/bake.py): lighting and shadows live in the textures, so there
 * are no lights, no shadow maps and no environment here; materials are unlit. Night and daylight are two
 * sets of atlases (models.tsx).
 */
function Objects({ build }: { build: boolean }) {
  return (
    // One Suspense for every model and texture, so the desk appears whole and ReadyGate runs once
    // everything is in the scene
    <Suspense fallback={null}>
      <BakedDesk />
      <MonitorScreen />
      <LaptopScreen />
      <TabletWithPen />
      <Polaroid />
      <ReadyGate />
      <Construct enabled={build} />
      <ThemeSweepDriver />
    </Suspense>
  );
}

export default function WorkbenchScene({
  tier,
  light = false,
  introDelay,
}: {
  tier: PerfTier;
  light?: boolean;
  introDelay: number;
}) {
  const still = tier === "low";
  const dpr = DPR[tier];
  // The build intro plays on the first visit of the session, on tiers that animate the camera.
  // Decided once: the frame-time monitor may lower the tier mid-intro, and that mustn't cut it off.
  // (Not in the light theme: the sequence is a night room powering up, so daylight gets the plain fade.)
  const [build] = useState(() => !still && !light && !isRepeatVisit());

  return (
    <Canvas
      // R3F wraps the canvas in a full-screen element with overflow: hidden. That makes it a scroll
      // box, and Chrome sent the page keys (arrows, Page Up/Down, Space) to it instead of the page,
      // where they did nothing. `clip` clips the same way without being a scroll box.
      style={{ overflow: "clip" }}
      dpr={dpr}
      frameloop="demand"
      camera={{ fov: 30, near: 0.02, far: 20, position: INTRO_FROM.wide }}
      // MSAA on every tier: without it thin edges (bezels, the light bar, the stand's ribbed
      // base) stair-step and shimmer. Rendering is on demand, so its cost is only paid in motion.
      gl={{ antialias: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        // Measurement hook (fix.md 0.3): the renderer on window.__gl in dev, or in production with ?perf
        if (import.meta.env.DEV || window.location.search.includes("perf"))
          (window as unknown as { __gl?: THREE.WebGLRenderer }).__gl = gl;
        if (import.meta.env.DEV || window.location.search.includes("perf")) {
          // fix.md 2.3: which GPU this run is on (Windows picks per browser, not per page)
          const ctx = gl.getContext();
          const info = ctx.getExtension("WEBGL_debug_renderer_info");
          console.info("[workbench] GPU:", info ? ctx.getParameter(info.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER));
        }
        gl.toneMapping = THREE.NoToneMapping; // the bake already carries its tone mapping
      }}
    >
      <color attach="background" args={[light ? "#e8e2d6" : "#100e0c"]} />
      <Objects build={build} />
      <Rig introDelay={introDelay} still={still} />
      <Invalidator />
      <LoadProgress />
      <SceneRenderer restAA={tier !== "low" && !DEV_NO_REST_AA} />
    </Canvas>
  );
}
