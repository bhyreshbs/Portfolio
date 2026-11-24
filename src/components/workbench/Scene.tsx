import { Suspense, useEffect, useRef } from "react";
import gsap from "gsap";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, useProgress } from "@react-three/drei";
import { easing } from "maath";
import type { PerfTier } from "@/utils/lowEnd";
import { pathProgress, stopIds, type StopId } from "@/utils/scenePath";
import { markSceneDirty, renderStats, sceneVersion, scrollRef, useScene } from "@/state/sceneStore";
import {
  Controller,
  Desk,
  Headphones,
  Keyboard,
  LaptopOnStand,
  Monitor,
  MouseAndPad,
  PenStand,
  Polaroid,
  Stylus,
  Tablet,
} from "./objects";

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
    wide: { fov: 30, pos: [-0.6, 1.0, 2.7], look: [0.12, 0.24, -0.2] },
    tall: { fov: 52, pos: [0.92, 1.55, 2.6], look: [0.92, 0.62, -0.3] },
    parallax: 1,
  },
  about: {
    // in close on the polaroid, framed for it lifted off the desk
    wide: { fov: 30, pos: [0.829, 0.204, 0.109], look: [0.903, 0.095, -0.361] },
    tall: { fov: 50, pos: [0.805, 0.203, 0.155], look: [0.97, 0.163, -0.37] },
    parallax: 0.3,
  },
  skills: {
    // square-on to the laptop screen
    wide: { fov: 30, pos: [0.882, 0.484, 0.402], look: [1.085, 0.21, -0.515] },
    tall: { fov: 50, pos: [0.903, 0.47, 0.358], look: [1.28, 0.4, -0.423] },
    parallax: 0.4,
  },
  work: {
    // facing the monitor, the way in to the projects
    wide: { fov: 30, pos: [0.55, 0.33, 1.0], look: [0.3, 0.29, -0.48] },
    tall: { fov: 50, pos: [0.547, 0.4, 0.93], look: [0.63, 0.55, -0.46] },
    parallax: 0.5,
  },
  contact: {
    // pulled up and back over the whole desk
    wide: { fov: 30, pos: [0.8, 1.45, 1.25], look: [0.45, 0.02, -0.15] },
    tall: { fov: 50, pos: [0.85, 1.9, 1.6], look: [0.85, 0.35, -0.2] },
    parallax: 0.8,
  },
};
// Where the intro move starts, before settling on the desk pose
const INTRO_FROM: Record<"wide" | "tall", V3> = { wide: [-0.2, 1.6, 3.5], tall: [0.92, 2.3, 3.2] };
// Travel between stops rises a little in the middle instead of sliding along the desk
const ARC_LIFT = 0.1;
// How long the camera takes to catch up with where the scroll says it should be (seconds).
// Kept short: Lenis already smooths the scroll itself, and two long easings in a row made the
// desk trail the wheel by over a second.
const SMOOTH_TIME = 0.3;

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
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function Rig({ introDelay, still }: { introDelay: number; still: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  const pointer = useRef({ x: 0, y: 0 });
  const look = useRef(new THREE.Vector3());
  const started = useRef<number | null>(null);
  // scratch vectors, reused every frame
  const scratch = useRef({ pos: new THREE.Vector3(), aim: new THREE.Vector3(), b: new THREE.Vector3() });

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
    const shape = size.width / size.height < 0.85 ? "tall" : "wide";

    // Where on the path: stop i, and f of the way to stop i + 1
    const ids = stopIds();
    const p = ids.length ? pathProgress() : 0;
    const i = Math.min(Math.floor(p), Math.max(0, ids.length - 1));
    const f = p - i;
    const A = POSES[ids[i] ?? "desk"];
    const B = POSES[ids[Math.min(i + 1, ids.length - 1)] ?? "desk"];
    const a = A[shape];
    const b = B[shape];

    // fromArray, not set(...spread): nothing is allocated per frame (fix.md 2.5)
    tmp.pos.fromArray(a.pos).lerp(tmp.b.fromArray(b.pos), f);
    tmp.pos.y += Math.sin(Math.PI * f) * ARC_LIFT;
    tmp.aim.fromArray(a.look).lerp(tmp.b.fromArray(b.look), f);

    // Intro: the camera settles onto the desk from higher and further back. It starts once the
    // scene is drawing (ready) and the page is revealed (preloader gone), so it is never spent
    // behind the preloader.
    if (started.current === null) {
      const { ready, revealed } = useScene.getState();
      if (ready && revealed) started.current = state.clock.elapsedTime;
    }
    const intro =
      still ? 1 : started.current === null ? 0 : easeOutCubic(clamp01((state.clock.elapsedTime - started.current - introDelay) / 2.6));
    tmp.pos.lerp(tmp.b.fromArray(INTRO_FROM[shape]), (1 - intro) * clamp01(1 - p));

    const cam = camera as THREE.PerspectiveCamera;
    const fov = lerp(a.fov, b.fov, f);
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }

    if (!still) {
      // cursor parallax: a few centimetres at the desk, less in close-ups
      const amount = lerp(A.parallax, B.parallax, f);
      tmp.pos.x += pointer.current.x * 0.05 * amount;
      tmp.pos.y -= pointer.current.y * 0.025 * amount;
    }

    if (look.current.lengthSq() === 0) look.current.copy(tmp.aim);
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

/** Publishes the asset loading progress for the preloader's bar (whole percent steps only). */
function LoadProgress() {
  const progress = useProgress((s) => Math.floor(s.progress));
  useEffect(() => {
    if (!useScene.getState().ready) useScene.getState().set({ progress: Math.min(progress, 99) });
  }, [progress]);
  return null;
}

/*
 * Shadows (fix.md 2.6, F5, interim until baking): the lights and almost everything they light
 * are static, so the shadow map is drawn only when the scene changes (a model in, the polaroid
 * moving, the theme or tier switching: all bump sceneVersion), not on every frame the camera
 * moves. Runs before the renderer (priority 0 < 1).
 */
function ShadowUpdater({ light, tier }: { light: boolean; tier: PerfTier }) {
  const get = useThree((s) => s.get);
  const last = useRef(-1);
  useEffect(() => {
    const { shadowMap } = get().gl;
    shadowMap.autoUpdate = false;
    shadowMap.needsUpdate = true;
    return () => {
      shadowMap.autoUpdate = true;
    };
  }, [get]);
  useEffect(() => {
    markSceneDirty(); // theme flips which light casts; tier changes the shadow map size
  }, [light, tier]);
  useFrame((state) => {
    const v = sceneVersion();
    if (v === last.current) return;
    last.current = v;
    state.gl.shadowMap.needsUpdate = true;
  });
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
const REST_SETTLE = 2; // plain frames once still, before blending starts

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
  private show = quadMaterial(THREE.NoBlending);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private view = new THREE.Matrix4();
  private proj = new THREE.Matrix4();
  private version = -1;
  private still = 0;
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
      this.still = 0;
      this.count = 0;
      gl.render(scene, camera);
      return true; // check again next frame: the camera may have come to rest
    }
    if (++this.still <= REST_SETTLE) {
      gl.render(scene, camera);
      return true;
    }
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
    if (this.count === 0) {
      gl.setRenderTarget(this.sum);
      gl.clear();
    }
    this.add.uniforms.map.value = this.sample.texture;
    this.drawQuad(this.add, this.sum);
    this.count++;
    this.show.uniforms.map.value = this.sum.texture;
    this.show.uniforms.weight.value = 1 / this.count;
    this.drawQuad(this.show, null);
    gl.autoClear = autoClear;
    // clearViewOffset recomputed the projection; keep the "moved" check from seeing a change
    this.proj.copy(camera.projectionMatrix);
    return this.count < REST_SAMPLES;
  }

  dispose() {
    this.sample.dispose();
    this.sum.dispose();
    this.add.dispose();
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

/** Reflections for metal and glass: a few soft light panels, no HDR download. */
function Reflections({ light }: { light: boolean }) {
  return (
    <Environment resolution={128} frames={1}>
      <Lightformer form="rect" intensity={light ? 2 : 0.6} color="#ffe2b8" position={[2, 2.5, 1]} scale={[3, 1.2, 1]} />
      <Lightformer form="rect" intensity={light ? 1.2 : 0.25} color="#b9c7ff" position={[-3, 1.5, 2]} scale={[2, 2, 1]} />
      <Lightformer form="circle" intensity={light ? 0.6 : 0.15} color="#ffffff" position={[0, 4, -1]} scale={2} />
    </Environment>
  );
}

function Objects({ shadowMap, light }: { shadowMap: number; light: boolean }) {
  return (
    // One Suspense for every model and texture, so the desk appears whole and ReadyGate runs
    // once everything is in the scene
    <Suspense fallback={null}>
      <Desk light={light} />
      <Monitor shadowMap={shadowMap} light={light} />
      {/* warm bias light behind the monitor, rimming it against the wall */}
      <pointLight position={[0.63, 0.32, -0.7]} color="#ffb877" intensity={light ? 0 : 0.7} distance={1.1} decay={2} />
      {/* Layout, left to right (desk spans x -0.1 to 2.0, z -0.6 to 0.3; +z is the front edge) */}
      <PenStand position={[0.27, 0, -0.46]} />
      <Headphones position={[0.12, 0, -0.3]} rotation={[0, 0.55, 0]} />
      <Tablet position={[0.16, 0, 0.1]} rotation={[0, 0.22, 0]} />
      <Stylus position={[0.36, 0, 0.17]} rotation={[0, 1.25, 0]} />
      <Keyboard position={[0.63, 0, -0.03]} rotation={[0, -0.02, 0]} />
      <MouseAndPad position={[1.0, 0, 0.02]} rotation={[0, -0.06, 0]} />
      <Polaroid position={[0.97, 0, -0.36]} rotation={[0, -0.3, 0]} />
      <LaptopOnStand position={[1.27, 0, -0.34]} rotation={[0, -0.45, 0]} />
      <Controller position={[1.4, 0, 0.07]} rotation={[0, -0.3, 0]} />
      <ReadyGate />
    </Suspense>
  );
}

export default function WorkbenchScene({
  tier,
  light,
  introDelay,
}: {
  tier: PerfTier;
  light: boolean;
  introDelay: number;
}) {
  const still = tier === "low";
  const shadowMap = tier === "high" ? 2048 : tier === "medium" ? 1024 : 0;
  const dpr = DPR[tier];

  return (
    <Canvas
      // three r187 removed PCFSoftShadowMap; PCFShadowMap now does the soft filtering itself.
      // (drei SoftShadows / PCSS was dropped too: 12 extra shadow samples per pixel, and its
      // shader patch trips Direct3D "uninitialized variable" warnings on Windows.)
      shadows={shadowMap > 0 ? { type: THREE.PCFShadowMap } : false}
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
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = light ? 1.0 : 1.05;
      }}
    >
      <color attach="background" args={[light ? "#e4ddd0" : "#100e0c"]} />
      <fog attach="fog" args={[light ? "#e4ddd0" : "#100e0c", 2.6, 6]} />

      <ambientLight intensity={light ? 0.55 : 0.05} color={light ? "#fff4e6" : "#a9b4d6"} />
      {/* Window light: cool moonlight at night, soft daylight in the light theme */}
      <directionalLight
        position={[-2.5, 3, 1.5]}
        intensity={light ? 1.6 : 0.18}
        color={light ? "#fff1dc" : "#8fa3e0"}
        castShadow={light && shadowMap > 0}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-2}
        shadow-camera-right={2}
        shadow-camera-top={2}
        shadow-camera-bottom={-2}
        shadow-bias={-0.0004}
      />
      <Reflections light={light} />
      <Objects shadowMap={shadowMap} light={light} />
      <Rig introDelay={introDelay} still={still} />
      <Invalidator />
      <LoadProgress />
      {shadowMap > 0 && <ShadowUpdater light={light} tier={tier} />}
      <SceneRenderer restAA={tier !== "low" && !DEV_NO_REST_AA} />
    </Canvas>
  );
}
