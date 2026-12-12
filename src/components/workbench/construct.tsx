import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { markSceneDirty, useScene } from "@/state/sceneStore";
import * as sound from "@/audio/introSound";
import type { EdgeJob } from "./edges.worker";

/*
 * The first-visit build intro. Once the visitor holds to enter (the gate, see Preloader), the room
 * is put together in front of them:
 *   1. its edges draw themselves in fine light, spreading out from the desk to the walls,
 *   2. its surfaces arrive as see-through blue holograms, tile by tile, then turn solid, each
 *      tile flashing cool white as it does, while the lines they cover go out,
 *   3. the solid room is still unlit: the light bars on the slat wall flicker on one pair at a
 *      time, the logo's halo comes up, the monitor's light bar and the screens power on, and the
 *      room's light fills in, as the page's text and navbar enter,
 *   4. the scene is handed back exactly as it is on every other visit.
 * Meanwhile the camera settles from high and far back onto the desk (Scene's Rig), and the sound
 * (audio/introSound.ts) follows the same clock.
 *
 * How: while the gate is up, every mesh gets a copy of its material with the build patched into
 * its shaders (a sphere around the desk that grows, broken into tiles; the hologram look; the
 * lighting faked by dimming the baked light and bringing it back around each lamp), the edge lines
 * are found in a worker, and both are compiled before "Hold to enter" shows, so nothing stalls once
 * it starts. At the end the original materials go back and the copies and lines are dropped, so
 * the site runs on its usual shaders afterwards.
 */

/** Where the build starts: the middle of the desk, a little above the desktop */
const ORIGIN = new THREE.Vector3(0.75, 0.15, 0);
/** How far the build reaches (m): past the room's farthest corner, ~5.3 m from the desk */
const REACH = 6;
/** How far the room reaches from the desk in the camera's view (m): the solid front crosses this
 *  much in its window, then everything past it (out of view) fills at once */
const VISIBLE = 2.6;
/** Surface tiles per metre */
const TILES = 16;
/** How far behind the front a tile may arrive (m): a broken edge, still read as one front */
const SCATTER = 0.2;
/** How far the hologram runs ahead of the solid surfaces (m) */
const HOLO = 0.55;
/** Depth of a newly solid tile's glint (m) */
const EDGE = 0.12;
/** Crease angle (degrees) above which a mesh edge is drawn as a line */
const CREASE = 28;
/** Line width in CSS pixels (soft edged, so it reads a little thinner) */
const LINE_PX = 2.2;
const LINE_COLOR = "#d6e4f2";
const EDGE_COLOR = "#8cc4ff";
const HOLO_COLOR = "#5fa8ff";

// Light sources, in the room's coordinates (metres, desktop y = 0, slat wall face near z = -0.15)
/** The four light bars on the slat wall (x), and when each switches on (s): the middle pair first */
const LAMPS = [
  { x: 0.38, at: 2.4 },
  { x: 1.02, at: 2.48 },
  { x: -0.06, at: 2.65 },
  { x: 1.58, at: 2.73 },
];
/** The logo sign's centre (x, y) and its halo coming up */
const LOGO_AT = [0.77, 0.76] as const;
const LOGO = { start: 2.88, span: 0.5 };
/** The monitor's light bar, lighting the desk */
const DESK = { start: 3.02, span: 0.35 };
/** Each screen's power-on, and its pan for the sound */
const SCREENS: Record<string, { at: number; pan: number }> = {
  screen_monitor: { at: 3.02, pan: 0 },
  screen_laptop: { at: 3.15, pan: 0.45 },
  screen_tablet: { at: 3.26, pan: -0.35 },
};
const SCREEN_BOOT = 0.75;
/** The rest of the room's light filling in */
const ROOM = { start: 3.08, span: 0.9 };
/** The room's light level before the lamps (share of the baked light, on the display's scale) */
const DARK = 0.26;
/** A light bar's switch-on: levels at 40 ms steps, then on */
const FLICKER = [0.75, 0, 0.9, 0.95, 0.12, 1];

// Timeline, in seconds from the visitor entering
const WIRE = { start: 0.1, span: 2.0 };
/** The solid front runs from HOLO behind the desk's centre out to VISIBLE */
const SOLID = { start: 0.6, span: 2.0 };
const LINES_OUT = { start: 2.6, span: 0.5 };
/** The page's text and navbar start entering (sets `revealed`) */
const REVEAL_AT = 3.0;
const END = 4.5;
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
const flicker = (dt: number) => (dt < 0 ? 0 : (FLICKER[Math.floor(dt / 0.04)] ?? 1));
const f = (v: number) => v.toFixed(3);

/** Shared by every patched material and the lines, so one write moves the whole build */
const uniforms = {
  uBuildOrigin: { value: ORIGIN },
  uBuildSolid: { value: 0 },
  uBuildWire: { value: 0 },
  uBuildFade: { value: 1 },
  uBuildTime: { value: 0 },
  uBuildRoom: { value: DARK },
  uBuildLamps: { value: new THREE.Vector4() },
  uBuildLogo: { value: 0 },
  uBuildDesk: { value: 0 },
  uBuildEdge: { value: new THREE.Color(EDGE_COLOR) },
  uBuildHolo: { value: new THREE.Color(HOLO_COLOR) },
  uBuildLine: { value: new THREE.Color(LINE_COLOR) },
  uBuildRes: { value: new THREE.Vector2(1, 1) },
  uBuildWidth: { value: LINE_PX },
};

const MAIN = /void\s+main\s*\(\s*\)\s*\{/;
const SURFACE_HEAD = /* glsl */ `
uniform vec3 uBuildOrigin;
uniform float uBuildSolid;
uniform float uBuildTime;
uniform float uBuildRoom;
uniform vec4 uBuildLamps;
uniform float uBuildLogo;
uniform float uBuildDesk;
uniform vec3 uBuildEdge;
uniform vec3 uBuildHolo;
varying vec3 vBuildPos;
float buildEdge;
float buildHolo;
float buildHoloEdge;
#ifdef BUILD_SCREEN
uniform float uBuildBoot;
varying vec2 vBuildUv;
#endif
`;
// A tile shows as a hologram once the hologram front has passed it, and turns solid once the solid
// front has, each by its own random lag (0 to SCATTER)
const SURFACE_TEST = /* glsl */ `
  {
    float d = distance(vBuildPos, uBuildOrigin);
    float lag = fract(sin(dot(floor(vBuildPos * ${TILES.toFixed(1)}), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float past = uBuildSolid - lag * ${f(SCATTER)} - d;
    float pastHolo = uBuildSolid + ${f(HOLO)} - fract(lag * 7.31 + 0.37) * ${f(SCATTER)} - d;
    if (pastHolo < 0.0) discard;
    buildHolo = past < 0.0 ? 1.0 : 0.0;
    buildHoloEdge = 1.0 - smoothstep(0.0, 0.1, pastHolo);
    // see-through: a hologram drops a fine stipple of its fragments
    if (buildHolo > 0.5 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < 0.3) discard;
    buildEdge = past < 0.0 ? 0.0 : 1.0 - smoothstep(0.0, ${f(EDGE)}, past);
  }
`;
// Around each light the baked light comes back as that light switches on; elsewhere it waits for the room
const POWER = /* glsl */ `
  vec3 bp = vBuildPos;
  float wall = 1.0 - smoothstep(0.0, 0.5, bp.z + 0.15);
  float lamps = max(
    max(uBuildLamps.x * exp(-pow((bp.x - ${f(LAMPS[0].x)}) / 0.17, 2.0)), uBuildLamps.y * exp(-pow((bp.x - ${f(LAMPS[1].x)}) / 0.17, 2.0))),
    max(uBuildLamps.z * exp(-pow((bp.x - ${f(LAMPS[2].x)}) / 0.17, 2.0)), uBuildLamps.w * exp(-pow((bp.x - ${f(LAMPS[3].x)}) / 0.17, 2.0))));
  float logo = uBuildLogo * exp(-(pow((bp.x - ${f(LOGO_AT[0])}) / 0.24, 2.0) + pow((bp.y - ${f(LOGO_AT[1])}) / 0.24, 2.0)));
  float desk = uBuildDesk * exp(-(pow((bp.x - 0.77) / 0.55, 2.0) + pow((bp.z - 0.2) / 0.4, 2.0))) * (1.0 - smoothstep(0.05, 0.4, abs(bp.y)));
  // the brightest texels are the lights and what they light: dark until the room (or their own light) comes up
  float glow = smoothstep(0.3, 0.7, max(real.r, max(real.g, real.b)));
  float room = uBuildRoom * mix(1.0, smoothstep(${f(DARK)}, 1.0, uBuildRoom), glow);
  vec3 lit = real * max(room, max(max(lamps, logo) * wall, desk));
`;
// A screen powers on: a thin line opens to the full picture with a flash, under fading scanlines
const BOOT = /* glsl */ `
  float s = uBuildBoot;
  float open = smoothstep(0.0, 0.3, s);
  float h = mix(0.006, 1.02, open * open);
  float inside = 1.0 - smoothstep(h - 0.012, h, abs(vBuildUv.y - 0.5) * 2.0);
  float flash = step(0.0, s) * (1.0 - smoothstep(0.0, 0.55, s));
  float crt = mix(0.72 + 0.28 * step(1.5, mod(gl_FragCoord.y, 3.0)), 1.0, smoothstep(0.7, 1.0, s));
  vec3 lit = (real * smoothstep(0.2, 0.8, s) * crt + vec3(0.78, 0.88, 1.0) * flash * (0.35 + 0.65 * (1.0 - open))) * inside;
  if (s < 0.0) lit = real * 0.025;
`;
const SURFACE_TINT = /* glsl */ `
  {
    vec3 real = gl_FragColor.rgb;
#ifdef BUILD_SCREEN
${BOOT}
#else
${POWER}
#endif
    float lum = dot(real, vec3(0.299, 0.587, 0.114));
    float rows = 0.55 + 0.45 * step(1.5, mod(gl_FragCoord.y + uBuildTime * 40.0, 3.0));
    vec3 fn = normalize(cross(dFdx(vBuildPos), dFdy(vBuildPos)));
    float rim = pow(1.0 - abs(dot(fn, normalize(cameraPosition - vBuildPos))), 3.0);
    vec3 holo = uBuildHolo * ((0.14 + 0.6 * lum) * rows + rim * 0.55 + buildHoloEdge * 0.8);
    gl_FragColor.rgb = mix(lit, holo, buildHolo) + uBuildEdge * buildEdge * buildEdge * (0.35 + 0.5 * lum);
  }
`;

/** A copy of a material with the build patched in (built-in and shader materials alike). */
function buildVariant(material: THREE.Material, screen: THREE.IUniform<number> | null): THREE.Material {
  const copy = material.clone();
  // a shader material's clone copies its uniforms, textures included: share the originals instead,
  // so the live screens (monitor picture) keep updating through the copy
  if ((material as THREE.ShaderMaterial).isShaderMaterial)
    (copy as THREE.ShaderMaterial).uniforms = (material as THREE.ShaderMaterial).uniforms;
  copy.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    if (screen) {
      shader.uniforms.uBuildBoot = screen;
      shader.defines = { ...shader.defines, BUILD_SCREEN: "" };
    }
    shader.vertexShader =
      "varying vec3 vBuildPos;\n#ifdef BUILD_SCREEN\nvarying vec2 vBuildUv;\n#endif\n" +
      shader.vertexShader.replace(
        MAIN,
        (m) => `${m}\n  vBuildPos = (modelMatrix * vec4(position, 1.0)).xyz;\n#ifdef BUILD_SCREEN\n  vBuildUv = uv;\n#endif\n`,
      );
    const fs = shader.fragmentShader.replace(MAIN, (m) => m + SURFACE_TEST);
    const end = fs.lastIndexOf("}");
    shader.fragmentShader = SURFACE_HEAD + fs.slice(0, end) + SURFACE_TINT + fs.slice(end);
  };
  copy.customProgramCacheKey = () => (screen ? "build-screen" : "build");
  return copy;
}

/**
 * The edge lines, as screen-space quads (WebGL draws GL lines one pixel wide): drawn where the
 * front has reached, brightest just behind it, over the holograms, gone once the surfaces are solid.
 */
function lineMaterial() {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform vec2 uBuildRes;
      uniform float uBuildWidth;
      attribute vec3 aStart;
      attribute vec3 aEnd;
      varying vec3 vBuildPos;
      varying float vSide;
      void main() {
        vec4 a = viewMatrix * vec4(aStart, 1.0);
        vec4 b = viewMatrix * vec4(aEnd, 1.0);
        // a few mm towards the camera, so a line wins against the hologram of its own surface
        a.xyz -= normalize(a.xyz) * 0.004;
        b.xyz -= normalize(b.xyz) * 0.004;
        vec3 wa = aStart;
        vec3 wb = aEnd;
        // cut the segment at the near plane, so a line running past the camera doesn't flip
        float zn = -projectionMatrix[3][2] / (projectionMatrix[2][2] - 1.0) - 0.001;
        if (a.z > zn && b.z > zn) {
          gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
          vBuildPos = wa;
          vSide = 0.0;
          return;
        }
        if (a.z > zn) {
          float k = (zn - b.z) / (a.z - b.z);
          a = mix(b, a, k);
          wa = mix(wb, wa, k);
        } else if (b.z > zn) {
          float k = (zn - a.z) / (b.z - a.z);
          b = mix(a, b, k);
          wb = mix(wa, wb, k);
        }
        vec4 ca = projectionMatrix * a;
        vec4 cb = projectionMatrix * b;
        vec2 dir = cb.xy / cb.w * uBuildRes - ca.xy / ca.w * uBuildRes;
        dir = length(dir) < 1e-5 ? vec2(1.0, 0.0) : normalize(dir);
        vec4 c = mix(ca, cb, position.x);
        c.xy += vec2(-dir.y, dir.x) * position.y * uBuildWidth / uBuildRes * c.w;
        gl_Position = c;
        vBuildPos = mix(wa, wb, position.x);
        vSide = position.y;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uBuildOrigin;
      uniform float uBuildWire;
      uniform float uBuildSolid;
      uniform float uBuildFade;
      uniform vec3 uBuildLine;
      varying vec3 vBuildPos;
      varying float vSide;
      void main() {
        float d = distance(vBuildPos, uBuildOrigin);
        if (d > uBuildWire) discard;
        float fresh = 1.0 - smoothstep(0.0, 0.45, uBuildWire - d);
        float uncovered = smoothstep(uBuildSolid - ${f(SCATTER)}, uBuildSolid + 0.05, d);
        float core = exp(-pow(vSide * 1.7, 2.0));
        gl_FragColor = vec4(uBuildLine * (0.3 + 0.7 * fresh) * uncovered * uBuildFade * core, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

/** One quad per segment (x: along it 0..1, y: across it -1..1), the segments as instance data. */
function lineGeometry(edges: Float32Array) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  const segments = new THREE.InstancedInterleavedBuffer(edges, 6, 1);
  g.setAttribute("aStart", new THREE.InterleavedBufferAttribute(segments, 3, 0));
  g.setAttribute("aEnd", new THREE.InterleavedBufferAttribute(segments, 3, 3));
  g.instanceCount = edges.length / 6;
  return g;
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
/**
 * `t`: the build's own clock (s), `last`: the previous frame's time (ms), `screens`: each screen's
 * power-on uniform, `cues`: sounds already played
 */
type Rig = {
  swaps: Swap[];
  lines: THREE.Mesh | null;
  screens: { boot: THREE.IUniform<number>; at: number; pan: number }[];
  t: number;
  last: number | null;
  cues: Set<string>;
};

/** Puts the original materials back and drops the copies and the lines (safe to call twice). */
function teardown(r: Rig) {
  for (const s of r.swaps) {
    s.mesh.material = s.original;
    for (const m of Array.isArray(s.variant) ? s.variant : [s.variant]) m.dispose();
  }
  r.swaps = [];
  r.screens = [];
  if (r.lines) {
    r.lines.removeFromParent();
    r.lines.geometry.dispose();
    (r.lines.material as THREE.Material).dispose();
    r.lines = null;
  }
  markSceneDirty();
}

/** Writes the build's state at time `t` (s) into the shared uniforms. */
function pose(t: number, r: Rig) {
  uniforms.uBuildTime.value = t;
  uniforms.uBuildWire.value = REACH * easeInOutSine(phase(t, WIRE));
  const solid = phase(t, SOLID);
  uniforms.uBuildSolid.value = solid >= 1 ? REACH + SCATTER : -HOLO + (VISIBLE + SCATTER + HOLO) * easeInOutSine(solid);
  uniforms.uBuildFade.value = 1 - phase(t, LINES_OUT);
  uniforms.uBuildLamps.value.set(...(LAMPS.map((l) => flicker(t - l.at)) as [number, number, number, number]));
  const logo = phase(t, LOGO);
  uniforms.uBuildLogo.value = easeInOutSine(logo) * (logo > 0.12 && logo < 0.2 ? 0.4 : 1);
  uniforms.uBuildDesk.value = easeInOutSine(phase(t, DESK));
  uniforms.uBuildRoom.value = DARK + (1 - DARK) * easeInOutSine(phase(t, ROOM));
  for (const s of r.screens) s.boot.value = t < s.at ? -1 : clamp01((t - s.at) / SCREEN_BOOT);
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
  const rig = useRef<Rig>({ swaps: [], lines: null, screens: [], t: 0, last: null, cues: new Set() });

  // Claim the intro before the desk is ready, so the gate waits for it
  useEffect(() => {
    const s = useScene.getState();
    if (enabled && !s.revealed && s.build === "off") s.set({ build: "preparing" });
    const r = rig.current;
    return () => {
      teardown(r);
      const { build, set } = useScene.getState();
      // cut short mid-play: the page must still come in
      if (build === "playing") {
        sound.stopIntroSound();
        set({ build: "done", revealed: true });
      } else if (build === "preparing" || build === "ready") set({ build: "off" });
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
        const lines = new THREE.Mesh(lineGeometry(edges), lineMaterial());
        lines.frustumCulled = false;
        lines.renderOrder = 1; // after the surfaces, so they hide what's behind them
        r.lines = lines;
        scene.add(lines);
        r.swaps = meshes.map((mesh) => {
          const original = mesh.material;
          const cue = SCREENS[mesh.name];
          const boot = cue ? { value: -1 } : null;
          if (cue && boot) r.screens.push({ boot, ...cue });
          const variant = Array.isArray(original) ? original.map((m) => buildVariant(m, boot)) : buildVariant(original, boot);
          mesh.material = variant;
          return { mesh, original, variant };
        });
        pose(0, r);
        gl.getDrawingBufferSize(uniforms.uBuildRes.value);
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

    gl.getDrawingBufferSize(uniforms.uBuildRes.value);
    uniforms.uBuildWidth.value = LINE_PX * gl.getPixelRatio();
    pose(t, r);

    // sounds, on the build's clock (none while a moment is held for checking)
    const cue = (name: string, at: number, play: () => void) => {
      if (t < at || r.cues.has(name)) return;
      r.cues.add(name);
      if (DEV_AT === null) play();
    };
    cue("enter", 0, () => sound.enter({ wire: [WIRE.start, WIRE.span], solid: [SOLID.start, SOLID.span] }));
    LAMPS.forEach((l, i) => cue(`lamp${i}`, l.at, () => sound.lamp(l.x - LOGO_AT[0])));
    cue("logo", LOGO.start, sound.logo);
    for (const [name, c] of Object.entries(SCREENS)) cue(name, c.at, () => sound.screen(c.pan));
    cue("resolve", ROOM.start, sound.resolve);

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
