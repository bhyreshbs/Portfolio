import { useMemo } from "react";
import * as THREE from "three";
import { useGLTF } from "@react-three/drei";
import { useScene } from "@/state/sceneStore";

/*
 * Loader for the baked desk (public/models/v2). Each GLB is one mesh whose lighting is baked
 * into a WebP atlas and marked KHR_materials_unlit, so three.js builds a MeshBasicMaterial for it:
 * no lights, no shadows and no tone mapping at draw time (the bake already carries all of that).
 * Geometry is Draco compressed; the decoder is served from /draco, so nothing comes from a CDN.
 * scripts/assets/pack-models.mjs makes these files from the Blender bakes.
 */
useGLTF.setDecoderPath("/draco/");

export const MODELS = {
  /** Room: walls, slat wall and its light bars, shelf, diamond panels, the logo sign, the wall socket */
  room: "/models/v2/room.glb",
  /** Herringbone floor and the rug under the desk */
  floor: "/models/v2/floor.glb",
  /** The desk and the chargers plugged in beside it */
  desk: "/models/v2/desk.glb",
  /** Monitor and bar, laptop and stand, keyboard, mouse and pad, the polaroid's stand, cables */
  tech: "/models/v2/tech.glb",
  /** Headphones, controller, tablet body, pen cup and pens */
  items: "/models/v2/items.glb",
  /** The stylus on its own, so it can leave the desk (frame in layout.ts) */
  stylus: "/models/v2/stylus.glb",
  /** The polaroid card on its own, so it can be picked up and turned over (pivot in layout.ts) */
  card: "/models/v2/card.glb",
  /** Monitor, laptop and tablet displays: three meshes sharing one blank material */
  screens: "/models/v2/screens.glb",
} as const;

/**
 * The lit models (everything whose lighting is baked in) exist twice: night in /models/v2 and daylight in
 * /models/v2/light (same geometry, other atlases). The polaroid card (flat colour) and the screens are shared.
 */
export type ModelName = keyof typeof MODELS;
export const LIT: ModelName[] = ["room", "floor", "desk", "tech", "items", "stylus"];
export function modelUrl(name: ModelName, theme: "dark" | "light") {
  return theme === "light" && LIT.includes(name) ? MODELS[name].replace("/v2/", "/v2/light/") : MODELS[name];
}

/**
 * The theme the models on the desk are for. A theme change loads the other set beside them and sweeps it in
 * (themeSweep.tsx); this moves on at the end, when that set is already loaded, so nothing suspends.
 */
export function useModelTheme() {
  return useScene((s) => s.modelTheme);
}

/** A baked model, cloned so it can be placed once or more, with tone mapping off on its materials. */
export function useBaked(url: string) {
  const { scene } = useGLTF(url);
  return useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        material.toneMapped = false; // baked colours are already final
        const map = (material as THREE.MeshBasicMaterial).map;
        // once per texture: the clones share it, and needsUpdate would upload the atlas again on every clone
        if (map && map.anisotropy !== 8) {
          map.anisotropy = 8; // seen at a slant on the desk (three clamps to what the GPU supports)
          map.needsUpdate = true;
        }
      }
    });
    return clone;
  }, [scene]);
}

/** One of the three display meshes from screens.glb ("screen_monitor", "screen_laptop", "screen_tablet"). */
export function useScreenGeometry(name: "screen_monitor" | "screen_laptop" | "screen_tablet") {
  const { scene } = useGLTF(MODELS.screens);
  return useMemo(() => {
    const mesh = scene.getObjectByName(name) as THREE.Mesh | undefined;
    return mesh?.geometry ?? null;
  }, [scene, name]);
}

// Start downloading as soon as this module loads, before the canvas mounts: the visitor's theme only (index.html
// sets the class before first paint), so nobody downloads the other set until they switch
const startTheme = typeof document !== "undefined" && document.documentElement.classList.contains("light") ? "light" : "dark";
(Object.keys(MODELS) as ModelName[]).forEach((name) => useGLTF.preload(modelUrl(name, startTheme)));
