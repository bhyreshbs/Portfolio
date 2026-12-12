import { useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { applyTheme, markSceneDirty, useScene } from "@/state/sceneStore";
import { LIT, modelUrl, useBaked, type ModelName } from "./models";

/*
 * Theme change on the desk: daylight pours in from the window. Switching to day, a front leaves the
 * window (front left of the room, where the daylight bake's window light stands: theme-light.py WINDOW)
 * and crosses the room; behind it the daylight set has replaced the night one, and the surfaces it has
 * just reached are briefly sunlit. Switching to night it runs back towards the window, dusk falling
 * ahead of it and a cool edge on the night side.
 *
 * Both sets are drawn while it runs (same places, slightly different meshes: each bake decimates on its
 * own). Each fragment checks its world position against the front: the incoming set draws behind it,
 * dithered over a band, pulled a little towards the camera so it wins where the two coincide; the
 * outgoing set draws until well past the band, so there is never a hole. Material copies exist only
 * while it runs; the incoming set's own materials take over at the end.
 *
 *   setTheme (sceneStore)  themeSweep.phase "loading": SweepIn mounts the other set (own Suspense)
 *   all LIT models in      "arming": the outgoing set takes its copies, shaders compile off-frame
 *   compiled               "running": the page's colours change with it (applyTheme), the front moves
 *   front past the room    modelTheme = the new theme, themeSweep = null: back to one set
 */

const DURATION = 1700; // ms
const BAND = 0.45; // m, the dithered edge
// three.js axes (Blender x, z, -y): the window light at (-0.9, -1.6, 1.5) in Blender, aimed across to the right
const ORIGIN = new THREE.Vector3(-0.9, 1.5, 1.6);
const AXIS = new THREE.Vector3(1, -0.25, -0.55).normalize();

const uniforms = {
  uSweepFront: { value: -1e6 },
  uSweepDir: { value: 1 },
  uSweepDay: { value: 1 },
  uSweepOrigin: { value: ORIGIN },
  uSweepAxis: { value: AXIS },
};

const MAIN = /void\s+main\s*\(\s*\)\s*\{/;
const HEAD = /* glsl */ `
uniform float uSweepFront;
uniform float uSweepDir;
uniform float uSweepDay;
uniform vec3 uSweepOrigin;
uniform vec3 uSweepAxis;
varying vec3 vSweepPos;
`;
// sweepX: how far behind the front this fragment is, in bands (> 0: reached)
const TEST = /* glsl */ `
  float sweepX = (uSweepFront - dot(vSweepPos - uSweepOrigin, uSweepAxis) * uSweepDir) / ${BAND.toFixed(3)};
#ifdef SWEEP_IN
  // interleaved gradient noise: a fine, even dither that holds still on screen
  float sweepNoise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (sweepX + sweepNoise - 0.5 < 0.0) discard;
#else
  if (sweepX > 1.6) discard;
#endif
`;
const TINT = /* glsl */ `
#ifdef SWEEP_IN
  {
    float rim = exp(-pow((sweepX - 0.6) * 1.1, 2.0));
    vec3 c = gl_FragColor.rgb;
    vec3 sun = c * (1.0 + 0.22 * rim) + vec3(1.0, 0.95, 0.86) * 0.03 * rim;
    vec3 moon = c + vec3(0.32, 0.46, 0.85) * 0.05 * rim;
    gl_FragColor.rgb = mix(moon, sun, uSweepDay);
  }
#else
  gl_FragColor.rgb *= 1.0 - (1.0 - uSweepDay) * 0.45 * exp(-pow((sweepX + 0.9) * 0.8, 2.0));
#endif
`;

type Role = "in" | "out";

function sweepVariant(material: THREE.Material, role: Role) {
  const copy = material.clone();
  if (role === "in") {
    copy.polygonOffset = true;
    copy.polygonOffsetFactor = -1;
    copy.polygonOffsetUnits = -4;
  }
  copy.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.defines = { ...shader.defines, [role === "in" ? "SWEEP_IN" : "SWEEP_OUT"]: "" };
    shader.vertexShader =
      "varying vec3 vSweepPos;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n  vSweepPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    const fs = shader.fragmentShader.replace(MAIN, (m) => m + TEST);
    const end = fs.lastIndexOf("}");
    shader.fragmentShader = HEAD + fs.slice(0, end) + TINT + fs.slice(end);
  };
  copy.customProgramCacheKey = () => `sweep-${role}`;
  return copy;
}

/** Give every mesh under `root` its sweep copy; returns the undo. */
function patch(root: THREE.Object3D, role: Role) {
  const undo: (() => void)[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const original = mesh.material;
    const copies = (Array.isArray(original) ? original : [original]).map((m) => sweepVariant(m, role));
    mesh.material = Array.isArray(original) ? copies : copies[0];
    undo.push(() => {
      mesh.material = original;
      copies.forEach((c) => c.dispose());
    });
  });
  return () => undo.forEach((u) => u());
}

// what the sweep is drawing, so the driver knows when everything is in and how far the front must run
const incoming = new Set<THREE.Object3D>();
const outgoing = new Set<THREE.Object3D>();

/** The other theme's copy of one baked model, while a sweep is on. Wrap it in its own Suspense. */
export function SweepIn({ name }: { name: ModelName }) {
  const to = useScene((s) => s.themeSweep?.to ?? "dark");
  const object = useBaked(modelUrl(name, to));
  useLayoutEffect(() => {
    const undo = patch(object, "in");
    incoming.add(object);
    return () => {
      incoming.delete(object);
      undo();
    };
  }, [object]);
  return <primitive object={object} />;
}

/** The model on the desk now: it takes its outgoing copy once the other set is in. */
export function useSweepOut(object: THREE.Object3D) {
  const armed = useScene((s) => s.themeSweep !== null && s.themeSweep.phase !== "loading");
  useLayoutEffect(() => {
    if (!armed) return;
    const undo = patch(object, "out");
    outgoing.add(object);
    return () => {
      outgoing.delete(object);
      undo();
    };
  }, [object, armed]);
}

/** Whether a sweep is on (its incoming set should be mounted). */
export const useSweeping = () => useScene((s) => s.themeSweep !== null);

// quick off the mark, settling at the far side
const ease = (p: number) => 1 - Math.pow(1 - p, 2.2) * (1 - 0.35 * p);

/** Runs the sweep: waits for the other set, compiles, then moves the front. One per scene. */
export function ThemeSweepDriver() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const run = useRef({ compiling: false, t0: 0, from: 0, to: 0 });

  useFrame((state) => {
    const sweep = useScene.getState().themeSweep;
    const r = run.current;
    if (!sweep) {
      r.compiling = false;
      return;
    }
    const set = useScene.getState().set;
    if (sweep.phase === "loading") {
      uniforms.uSweepFront.value = -1e6; // the incoming set draws nothing until its run
      state.invalidate(); // the canvas draws on demand: keep checking until the set is in
      if (incoming.size >= LIT.length) set({ themeSweep: { ...sweep, phase: "arming" } });
      return;
    }
    if (sweep.phase === "arming") {
      if (r.compiling) return;
      if (outgoing.size < LIT.length) {
        state.invalidate();
        return;
      }
      r.compiling = true;
      // where the front starts and stops: only what is in view counts (the rest would be dead time). Rays
      // from the camera across the screen end on the room's shell; the shell and the camera's near
      // surroundings bound what the front has to cross.
      const dir = sweep.to === "light" ? 1 : -1;
      const box = new THREE.Box3();
      outgoing.forEach((o) => box.expandByObject(o));
      const ray = new THREE.Ray();
      const hit = new THREE.Vector3();
      let lo = Infinity;
      let hi = -Infinity;
      const reach = (p: THREE.Vector3) => {
        const d = hit.copy(p).sub(ORIGIN).dot(AXIS) * dir;
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      };
      for (let i = 0; i <= 8; i++)
        for (let j = 0; j <= 8; j++) {
          ray.origin.setFromMatrixPosition(camera.matrixWorld);
          ray.direction.set(i / 4 - 1, j / 4 - 1, 0.5).unproject(camera).sub(ray.origin).normalize();
          reach(ray.at(0.8, new THREE.Vector3()));
          const end = ray.intersectBox(box, new THREE.Vector3());
          if (end) reach(end);
        }
      r.from = lo - BAND * 0.4;
      r.to = hi + BAND * 1.7;
      uniforms.uSweepDir.value = dir;
      uniforms.uSweepDay.value = sweep.to === "light" ? 1 : 0;
      uniforms.uSweepFront.value = r.from;
      const begin = () => {
        if (useScene.getState().themeSweep !== sweep) return;
        r.t0 = performance.now();
        applyTheme(sweep.to, sweep.instant ? 0 : DURATION * 0.75);
        set({ themeSweep: { ...sweep, phase: "running" } });
      };
      // compile the copies off the frame (KHR_parallel_shader_compile), so the sweep starts smoothly
      gl.compileAsync(scene, camera).then(begin, begin);
      return;
    }
    // running
    const p = sweep.instant ? 1 : Math.min(1, (performance.now() - r.t0) / DURATION);
    uniforms.uSweepFront.value = r.from + (r.to - r.from) * ease(p);
    markSceneDirty();
    state.invalidate();
    // the front stays where it ended until React has put the new set in place (the copies would show the old one)
    if (p >= 1) {
      set({ modelTheme: sweep.to, themeSweep: null });
    }
  });
  return null;
}
