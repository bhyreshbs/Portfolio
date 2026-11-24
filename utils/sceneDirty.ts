/**
 * A change counter for things in the 3D scene that change without the camera moving (the
 * laptop terminal printing, the polaroid lifting or turning over, a texture redrawn). The
 * at-rest anti-aliasing blends many frames of a still scene, so it restarts whenever this
 * counter moves; otherwise an animation would leave ghosts of its old frames behind.
 */
let version = 0;

export function markSceneDirty() {
  version++;
}

export function sceneVersion() {
  return version;
}
