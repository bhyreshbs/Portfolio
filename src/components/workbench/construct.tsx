import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { markSceneDirty, useScene } from "@/state/sceneStore";
import type { EdgeJob } from "./edges.worker";

/*
 * The first-visit build intro. Once the visitor holds to enter (the gate, see Preloader), the room
 * is put together in front of them:
 *   1. its edges draw themselves in thin light, spreading out from the desk to the walls,
 *   2. its surfaces fill in behind them, tile by tile, each tile arriving with a brief cool-white
 *      edge, while the lines it covers go out,
 *   3. the page's text and navbar enter as the last walls fill in, and the scene is handed back
 *      exactly as it is on every other visit.
 * Meanwhile the camera settles from high and far back onto the desk (Scene's Rig).
 *
 * How: while the gate is up, every mesh gets a copy of its material with a reveal test patched
 * into its shaders (a sphere around the desk that grows, broken into tiles), the edge lines are
 * found in a worker, and both are compiled before "Hold to enter" shows, so nothing stalls once it
 * starts. At the end the original materials go back and the copies and lines are dropped, so the
 * site runs on its usual shaders afterwards.
 */

/** Where the build starts: the middle of the desk, a little above the desktop */
const ORIGIN = new THREE.Vector3(0.75, 0.15, 0);
/** How far the build reaches (m): past the room's farthest corner, ~5.3 m from the desk */
const REACH = 6;
/** Surface tiles per metre */
const TILES = 16;
/** How far behind the front a tile may arrive (m): spreads the fill into a broken edge, not a clean shell */
const SCATTER = 0.5;
/** Depth of a newly arrived tile's light edge (m) */
const EDGE = 0.14;
/** Crease angle (degrees) above which a mesh edge is drawn as a line */
const CREASE = 28;
const LINE_COLOR = "#d6e4f2";
const EDGE_COLOR = "#e4eef8";

// Timeline, in seconds from the visitor entering
const WIRE = { start: 0.1, span: 2.0 };
const SOLID = { start: 1.0, span: 2.7 };
const LINES_OUT = { start: 3.1, span: 0.7 };
/** The page's text and navbar start entering (sets `revealed`) */
const REVEAL_AT = 2.4;
const END = 3.9;
/** Most the build's clock moves in one frame (s): a stalled frame slows the build rather than skipping part of it */
const MAX_STEP = 1 / 20;
/** Longest the preparation may take after the desk is ready before the intro is dropped (ms) */
const PREPARE_MAX_MS = 5000;

// Dev only: ?buildAt=1.6 holds the build at that second, for checking a moment of it
const DEV_AT: number | null = (() => {
  if (import.meta.env.PROD || typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get("buildAt");
  return v === null ? null : Number(v);
})();

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeInOutSine = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;
const phase = (t: number, w: { start: number; span: number }) => clamp01((t - w.start) / w.span);

/** Shared by every patched material and the lines, so one write moves the whole build */
const uniforms = {
  uBuildOrigin: { value: ORIGIN },
  uBuildSolid: { value: 0 },
  uBuildWire: { value: 0 },
  uBuildFade: { value: 1 },
  uBuildEdge: { value: new THREE.Color(EDGE_COLOR) },
  uBuildLine: { value: new THREE.Color(LINE_COLOR) },
};

const MAIN = /void\s+main\s*\(\s*\)\s*\{/;
const SURFACE_HEAD = /* glsl */ `
uniform vec3 uBuildOrigin;
uniform float uBuildSolid;
uniform vec3 uBuildEdge;
varying vec3 vBuildPos;
float buildEdge;
`;
// A tile shows once the front has passed it by its own random lag (0 to SCATTER)
const SURFACE_TEST = /* glsl */ `
  {
    float d = distance(vBuildPos, uBuildOrigin);
    float lag = fract(sin(dot(floor(vBuildPos * ${TILES.toFixed(1)}), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float past = uBuildSolid - lag * ${SCATTER.toFixed(2)} - d;
    if (past < 0.0) discard;
    buildEdge = 1.0 - smoothstep(0.0, ${EDGE.toFixed(2)}, past);
  }
`;
const SURFACE_TINT = /* glsl */ `
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uBuildEdge, buildEdge * 0.8);
`;

/** A copy of a material with the build's reveal test patched in (built-in and shader materials alike). */
function buildVariant(material: THREE.Material): THREE.Material {
  const copy = material.clone();
  // a shader material's clone copies its uniforms, textures included: share the originals instead,
  // so the live screens (monitor picture) keep updating through the copy
  if ((material as THREE.ShaderMaterial).isShaderMaterial)
    (copy as THREE.ShaderMaterial).uniforms = (material as THREE.ShaderMaterial).uniforms;
  copy.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      "varying vec3 vBuildPos;\n" +
      shader.vertexShader.replace(MAIN, (m) => `${m}\n  vBuildPos = (modelMatrix * vec4(position, 1.0)).xyz;`);
    const fs = shader.fragmentShader.replace(MAIN, (m) => m + SURFACE_TEST);
    const end = fs.lastIndexOf("}");
    shader.fragmentShader = SURFACE_HEAD + fs.slice(0, end) + SURFACE_TINT + fs.slice(end);
  };
  copy.customProgramCacheKey = () => "build";
  return copy;
}

/** The edge lines: drawn where the front has reached, brightest just behind it, gone once surfaces cover them. */
function lineMaterial() {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vBuildPos;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vBuildPos = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uBuildOrigin;
      uniform float uBuildWire;
      uniform float uBuildSolid;
      uniform float uBuildFade;
      uniform vec3 uBuildLine;
      varying vec3 vBuildPos;
      void main() {
        float d = distance(vBuildPos, uBuildOrigin);
        if (d > uBuildWire) discard;
        float fresh = 1.0 - smoothstep(0.0, 0.45, uBuildWire - d);
        float uncovered = smoothstep(uBuildSolid - ${SCATTER.toFixed(2)}, uBuildSolid, d);
        gl_FragColor = vec4(uBuildLine * (0.2 + 0.8 * fresh) * uncovered * uBuildFade, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

/** Edge lines of every mesh, in world space, found in a worker. */
function findEdges(meshes: THREE.Mesh[]): Promise<Float32Array> {
  const v = new THREE.Vector3();
  const parts: EdgeJob["parts"] = meshes.map((mesh) => {
    mesh.updateWorldMatrix(true, false);
    const source = mesh.geometry.getAttribute("position");
    const position = new Float32Array(source.count * 3);
    for (let i = 0; i < source.count; i++) v.fromBufferAttribute(source, i).applyMatrix4(mesh.matrixWorld).toArray(position, i * 3);
    const index = mesh.geometry.index ? Uint32Array.from(mesh.geometry.index.array) : null;
    return { position, index };
  });
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./edges.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<Float32Array>) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(e);
    };
    const transfer = parts.flatMap((p) => (p.index ? [p.position.buffer, p.index.buffer] : [p.position.buffer]));
    worker.postMessage({ parts, angle: CREASE } satisfies EdgeJob, transfer);
  });
}

type Swap = { mesh: THREE.Mesh; original: THREE.Material | THREE.Material[]; variant: THREE.Material | THREE.Material[] };
/** `t`: the build's own clock (s), `last`: the previous frame's time (ms) */
type Rig = { swaps: Swap[]; lines: THREE.LineSegments | null; t: number; last: number | null };

/** Puts the original materials back and drops the copies and the lines (safe to call twice). */
function teardown(r: Rig) {
  for (const s of r.swaps) {
    s.mesh.material = s.original;
    for (const m of Array.isArray(s.variant) ? s.variant : [s.variant]) m.dispose();
  }
  r.swaps = [];
  if (r.lines) {
    r.lines.removeFromParent();
    r.lines.geometry.dispose();
    (r.lines.material as THREE.Material).dispose();
    r.lines = null;
  }
  markSceneDirty();
}

/**
 * Prepares and plays the build intro (see the top of this file). `enabled` is decided once by the
 * scene: first visit of the session, and a tier that animates the camera at all.
 */
export function Construct({ enabled }: { enabled: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const ready = useScene((s) => s.ready);
  const rig = useRef<Rig>({ swaps: [], lines: null, t: 0, last: null });

  // Claim the intro before the desk is ready, so the gate waits for it
  useEffect(() => {
    const s = useScene.getState();
    if (enabled && !s.revealed && s.build === "off") s.set({ build: "preparing" });
    const r = rig.current;
    return () => {
      teardown(r);
      const { build, set } = useScene.getState();
      // cut short mid-play: the page must still come in
      if (build === "playing") set({ build: "done", revealed: true });
      else if (build === "preparing" || build === "ready") set({ build: "off" });
    };
  }, [enabled]);

  // The page was revealed without the intro (the visitor skipped it, or the gate gave up waiting)
  useEffect(() => {
    const r = rig.current;
    return useScene.subscribe((s) => {
      if (s.revealed && (s.build === "preparing" || s.build === "ready")) {
        teardown(r);
        s.set({ build: "off" });
      }
    });
  }, []);

  // Once every model is in: material copies, edge lines, then compile both while the gate is up
  useEffect(() => {
    if (!ready || useScene.getState().build !== "preparing") return;
    let live = true;
    const r = rig.current;
    const still = () => live && useScene.getState().build === "preparing";
    const giveUp = setTimeout(() => {
      if (!still()) return;
      teardown(r);
      useScene.getState().set({ build: "off" });
    }, PREPARE_MAX_MS);

    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    findEdges(meshes)
      .then((edges) => {
        if (!still()) return;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(edges, 3));
        const lines = new THREE.LineSegments(geometry, lineMaterial());
        lines.frustumCulled = false;
        lines.renderOrder = 1; // after the surfaces, so they hide what's behind them
        r.lines = lines;
        scene.add(lines);
        r.swaps = meshes.map((mesh) => {
          const original = mesh.material;
          const variant = Array.isArray(original) ? original.map(buildVariant) : buildVariant(original);
          mesh.material = variant;
          return { mesh, original, variant };
        });
        uniforms.uBuildSolid.value = 0;
        uniforms.uBuildWire.value = 0;
        uniforms.uBuildFade.value = 1;
        return gl.compileAsync(scene, camera);
      })
      .then(() => {
        if (!still()) return;
        gl.render(scene, camera); // warm-up draw, hidden behind the gate
        useScene.getState().set({ build: "ready" });
        invalidate();
      })
      .catch(() => {
        if (!live) return;
        teardown(r);
        if (useScene.getState().build === "preparing") useScene.getState().set({ build: "off" });
      });
    return () => {
      live = false;
      clearTimeout(giveUp);
    };
  }, [ready, scene, gl, camera, invalidate]);

  useFrame((state) => {
    const s = useScene.getState();
    const r = rig.current;
    if (s.build !== "playing" || !r.lines) return;
    const now = performance.now();
    r.t += r.last === null ? 0 : Math.min((now - r.last) / 1000, MAX_STEP);
    r.last = now;
    const t = DEV_AT ?? r.t;

    uniforms.uBuildWire.value = REACH * easeInOutSine(phase(t, WIRE));
    uniforms.uBuildSolid.value = (REACH + SCATTER) * easeInOutSine(phase(t, SOLID));
    uniforms.uBuildFade.value = 1 - phase(t, LINES_OUT);
    if (t >= REVEAL_AT && !s.revealed) s.set({ revealed: true });
    markSceneDirty();
    if (t >= END) {
      teardown(r);
      s.set({ build: "done" });
    }
    state.invalidate();
  });

  return null;
}
