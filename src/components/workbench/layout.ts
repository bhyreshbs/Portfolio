/*
 * Where the live parts of the baked desk are, in the scene's own axes (x right, y up, z toward
 * the viewer; the desk top is y = 0). Read from the Blender master by
 * scripts/assets/export-layout.py and scripts/assets/bake.py (--frame): re-run them and update
 * these numbers if a part is moved in Blender.
 */

export type V3 = [number, number, number];
export type Quat = [number, number, number, number]; // x, y, z, w

/** Flat screens: centre, axes and size. `up` is the top of the picture, `right` its right edge. */
export interface ScreenFrame {
  center: V3;
  right: V3;
  up: V3;
  normal: V3;
  width: number;
  height: number;
}

export const TABLET_SCREEN: ScreenFrame = {
  center: [0.37693, 0.0086, 0.092],
  right: [0.9763, 0.0, -0.21644],
  up: [-0.21644, 0.0, -0.9763], // toward the pen-magnet edge: the top of the page in landscape
  normal: [0.0, 1.0, 0.0],
  width: 0.2737,
  height: 0.1937,
};

export const MONITOR_SCREEN = { center: [0.76966, 0.3408, -0.09284] as V3, normal: [-0.06453, 0.0, 0.99792] as V3, width: 0.597, height: 0.336 };
export const LAPTOP_SCREEN = { center: [1.33085, 0.28226, -0.17401] as V3, normal: [-0.43331, 0.08716, 0.89702] as V3, width: 0.2864, height: 0.179 };

/**
 * The stylus's own frame: origin at the pen's centre, +x toward the nib, y roughly up. Its mesh is
 * in that frame, so this transform is also its rest pose on the desk. `halfLength`: centre to nib.
 */
export const STYLUS = {
  position: [0.43158, 0.014, 0.10389] as V3,
  quaternion: [0.621416, 0.337457, -0.337405, 0.621388] as Quat,
  halfLength: 0.0876,
};

/** The polaroid card's pivot (bottom centre) and its rest pose leaning on the stand. Its mesh is in that frame. */
export const CARD = {
  position: [0.99323, 0.014, 0.01373] as V3,
  quaternion: [-0.14615, -0.147797, -0.022088, 0.97791] as Quat,
  center: [0.99785, 0.06516, -0.00121] as V3,
};
