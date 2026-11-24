import { useMemo } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/*
 * Loader for the Blender models in /public. They are Draco compressed; the decoder is
 * served from /draco so nothing is fetched from a third-party CDN.
 */
useGLTF.setDecoderPath("/draco/");

type GroupProps = React.ComponentProps<"group">;

type GlbProps = GroupProps & {
  url: string;
  /** Meshes cast and receive shadows (turn off for small or distant props) */
  shadows?: boolean;
};

/*
 * The Blender models keep every part as its own object (the monitor alone has ~165: 78 vents,
 * a dozen light-bar icons...). Each one is a draw call, twice over with shadows, and that was
 * most of the frame time. Static parts never move on their own, so they are baked into one
 * mesh per material. Nodes code needs to reach (a screen to portal onto, a part that
 * animates) are named in `keep` and stay separate, along with everything under them.
 */
function mergeStatic(root: THREE.Object3D, keep: ReadonlySet<string>) {
  root.updateMatrixWorld(true);
  const kept = (o: THREE.Object3D) => {
    for (let p: THREE.Object3D | null = o; p && p !== root; p = p.parent) if (keep.has(p.name)) return true;
    return false;
  };
  const buckets = new Map<string, { material: THREE.Material; geos: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || kept(m)) return;
    const g = m.geometry;
    // geometries only merge when they carry the same attributes and are all indexed or not
    const key = `${m.material.uuid}|${Object.keys(g.attributes).sort().join(",")}|${g.index ? 1 : 0}`;
    const bucket = buckets.get(key) ?? { material: m.material, geos: [], meshes: [] };
    bucket.geos.push(g.clone().applyMatrix4(m.matrixWorld));
    bucket.meshes.push(m);
    buckets.set(key, bucket);
  });
  for (const { material, geos, meshes } of buckets.values()) {
    if (meshes.length < 2) continue;
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    meshes.forEach((m) => m.removeFromParent());
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `merged:${material.name}`;
    root.add(mesh);
  }
}

const TEXTURE_SLOTS = ["map", "emissiveMap", "normalMap", "roughnessMap", "metalnessMap", "aoMap"] as const;

/**
 * Runtime fixes on the Blender materials (interim, until the baked materials of fix.md
 * Phase 4 replace them):
 * - F6: no transmission. The controller's ABXY buttons were 45% transmissive, which makes
 *   three.js draw the whole opaque scene again into a transmission target on every frame
 *   (~0.8 ms on the RTX, ~1.5 ms on the Iris Xe). They are near-black, glossy and clear-coated,
 *   so opaque they read the same at desk distance.
 * - Anisotropic filtering on every texture, for surfaces seen at a slant (three clamps to the
 *   GPU's maximum).
 */
function prepareMaterial(material: THREE.Material) {
  const m = material as THREE.MeshPhysicalMaterial;
  if (m.transmission > 0) m.transmission = 0;
  for (const slot of TEXTURE_SLOTS) {
    const texture = m[slot];
    if (texture && texture.anisotropy < 8) {
      texture.anisotropy = 8;
      texture.needsUpdate = true;
    }
  }
}

/**
 * A GLB's scene, cloned so it can be placed more than once, static parts merged, shadows on.
 * Use it directly when code needs to reach into the model (find a node, portal content onto it).
 */
export function useGlb(
  url: string,
  {
    shadows = true,
    keep = [],
    pose,
  }: {
    shadows?: boolean;
    keep?: string[];
    /** Re-poses parts of the fresh clone before merging. Pass a module-level function (stable). */
    pose?: (root: THREE.Object3D) => void;
  } = {},
) {
  const { scene } = useGLTF(url);
  const keepKey = keep.join("|");
  return useMemo(() => {
    const clone = scene.clone(true);
    pose?.(clone);
    mergeStatic(clone, new Set(keepKey ? keepKey.split("|") : []));
    clone.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) prepareMaterial(material);
    });
    return clone;
  }, [scene, shadows, keepKey, pose]);
}

/** One GLB as a group. */
export function GlbModel({ url, shadows = true, ...props }: GlbProps) {
  const model = useGlb(url, { shadows });
  return (
    <group {...props}>
      <primitive object={model} />
    </group>
  );
}

export const MODELS = {
  desk: "/desk/desk.glb",
  monitor: "/monitor/lenovo-monitor.glb",
  penstand: "/monitor/penstand.glb",
  laptop: "/laptop/laptop-stand.glb",
  headphones: "/headphones/headphones.glb",
  keyboard: "/keyboard/keyboard.glb",
  mouse: "/mouse/portronics-mouse.glb",
  // stand only: card and placeholder photo stripped (scripts/assets/strip-polaroid.mjs)
  polaroid: "/models/v2/polaroid.v1.glb",
  controller: "/controller/kreo-surge-ultra.glb",
  tablet: "/tablet/oneplus-pad-3.glb",
  stylus: "/tablet/oneplus-stylo-2.glb",
} as const;

// Start downloading as soon as this module loads, before the canvas mounts
Object.values(MODELS).forEach((url) => useGLTF.preload(url));
