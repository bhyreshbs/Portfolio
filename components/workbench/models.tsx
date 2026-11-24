"use client";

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

/**
 * A GLB's scene, cloned so it can be placed more than once, static parts merged, shadows on.
 * Use it directly when code needs to reach into the model (find a node, portal content onto it).
 */
export function useGlb(
  url: string,
  {
    shadows = true,
    keep = [],
    drop = [],
    pose,
  }: {
    shadows?: boolean;
    keep?: string[];
    drop?: string[];
    /** Re-poses parts of the fresh clone before merging. Pass a module-level function (stable). */
    pose?: (root: THREE.Object3D) => void;
  } = {},
) {
  const { scene } = useGLTF(url);
  const keepKey = keep.join("|");
  const dropKey = drop.join("|");
  return useMemo(() => {
    const clone = scene.clone(true);
    // `drop`: nodes the page replaces with its own content (removed before merging)
    if (dropKey) dropKey.split("|").forEach((n) => clone.getObjectByName(n)?.removeFromParent());
    pose?.(clone);
    mergeStatic(clone, new Set(keepKey ? keepKey.split("|") : []));
    clone.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = shadows;
        o.receiveShadow = shadows;
      }
    });
    return clone;
  }, [scene, shadows, keepKey, dropKey, pose]);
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
  polaroid: "/polaroid/polaroid.glb",
  controller: "/controller/kreo-surge-ultra.glb",
  tablet: "/tablet/oneplus-pad-3.glb",
  stylus: "/tablet/oneplus-stylo-2.glb",
} as const;

// Start downloading as soon as this module loads, before the canvas mounts
Object.values(MODELS).forEach((url) => useGLTF.preload(url));
