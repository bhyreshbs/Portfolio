import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { RoundedBox, useTexture } from "@react-three/drei";
import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { holdProgress, pathProgress, stopIndex } from "@/utils/scenePath";
import { markSceneDirty, useScene } from "@/state/sceneStore";
import { skillCommand, skillOutput, type SkillFlag } from "@/utils/skillsTerminal";
import {
  captionTexture,
  polaroidBackTexture,
  terminalScreen,
  TERM_COLORS,
  type TermLine,
  wallpaperTexture,
} from "./textures";
import { GlbModel, MODELS, useGlb } from "./models";

/*
 * Bhyresh's desk, rebuilt. Units are metres, the desktop surface is y = 0 and +z points at
 * the viewer. Everything is modelled at real-world size so the light falls on it believably.
 */

type V3 = [number, number, number];
type GroupProps = React.ComponentProps<"group">;

RectAreaLightUniformsLib.init();

// ───────────────────────────── Room ─────────────────────────────

// The Blender desk is 1.4 x 0.6 m with the floor at y = 0 and the top at 0.755 m. It is scaled
// up so the whole set (x 0 to 1.7) sits on it, centred under that set, and
// dropped so its top is at the scene's y = 0.
const DESK_SCALE = 1.5;
const DESK_TOP = 0.755; // Desk_Top node sits at 0.725 and is 0.03 thick

export function Desk({ light }: { light: boolean }) {
  return (
    <group>
      <GlbModel
        url={MODELS.desk}
        position={[0.95, -DESK_TOP * DESK_SCALE, -0.15]}
        scale={DESK_SCALE}
      />
      <mesh position={[0, 1.2, -0.78]} receiveShadow>
        <planeGeometry args={[8, 3.2]} />
        <meshStandardMaterial color={light ? "#d9d1c3" : "#2c2722"} roughness={0.95} />
      </mesh>
    </group>
  );
}

// ───────────────────────────── Monitor ─────────────────────────────

/*
 * The Blender Lenovo monitor, BenQ ScreenBar included. Its origin is the centre of the base
 * on the desk. The panel's `Screen` node is a flat plane facing +z (0.4766 x 0.2681 m, no UVs);
 * the live wallpaper is portalled onto it so it follows the panel's 6° tilt. The light bar's
 * diffuser sits at about (0, 0.433, 0.048) in model space; the spotlight hangs just below it.
 */
export const MONITOR = { position: [0.63, 0, -0.46] as V3, screenW: 0.4766, screenH: 0.2681 };
const BAR_LIGHT: V3 = [0, 0.425, 0.055];

export function Monitor({ shadowMap, light }: { shadowMap: number; light: boolean }) {
  const model = useGlb(MODELS.monitor, { keep: ["Screen"] });
  const screen = useMemo(() => model.getObjectByName("Screen") ?? null, [model]);
  const wallpaper = useMemo(() => wallpaperTexture(), []);
  const { screenW: W, screenH: H } = MONITOR;

  const glow = useRef<THREE.RectAreaLight>(null);
  const bar = useRef<THREE.SpotLight>(null);
  const barTarget = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(0.05, 0, 0.26);
    return o;
  }, []);
  useEffect(() => {
    // aim the screen's glow forward and down onto the desk, in the screen's own frame
    glow.current?.lookAt(glow.current.localToWorld(new THREE.Vector3(0, -0.2, 1)));
    if (bar.current) bar.current.target = barTarget;
  }, [barTarget, screen]);

  return (
    <group position={MONITOR.position} rotation={[0, -0.06, 0]}>
      <primitive object={barTarget} />
      <primitive object={model} />
      {screen &&
        createPortal(
          <>
            {/* 1 mm inset so the square corners stay inside the GLB's rounded glass */}
            <mesh position={[0, 0, 0.0004]}>
              <planeGeometry args={[W - 0.002, H - 0.002]} />
              <meshBasicMaterial map={wallpaper} toneMapped={false} />
            </mesh>
            {/* the wallpaper's light on the desk */}
            <rectAreaLight ref={glow} width={W} height={H} color="#ffcf9e" intensity={light ? 1.5 : 3} position={[0, 0, 0.01]} />
          </>,
          screen,
        )}

      {/* Light bar: a warm pool thrown forward onto the desk */}
      <group position={BAR_LIGHT}>
        <spotLight
          ref={bar}
          position={[0, 0, 0]}
          color="#ffd29c"
          intensity={light ? 1.2 : 3}
          angle={1.05}
          penumbra={0.9}
          distance={3}
          decay={2}
          castShadow={shadowMap > 0}
          shadow-mapSize={[shadowMap || 512, shadowMap || 512]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.01}
          shadow-camera-near={0.03}
          shadow-camera-far={2.5}
        />
      </group>
    </group>
  );
}

// ─────────────────────── Laptop on a stand ───────────────────────

/*
 * The Blender laptop on its stand, as one model with its origin at the centre of the stand's
 * base. The lid's `Screen` node is a 0.3446 x 0.2154 m plane (16:10, like the terminal canvas)
 * with no UVs, so the live terminal is portalled onto it.
 */
const LAPTOP_SCREEN = { w: 0.3446, h: 0.2154 };

/** Output of the skills command as terminal lines: a comment per group, then its skills. */
function skillLines(flag: SkillFlag): TermLine[] {
  const { groups, summary } = skillOutput(flag);
  const lines: TermLine[] = [];
  for (const g of groups) {
    lines.push({ text: `# ${g.title.toLowerCase()}`, color: TERM_COLORS.dim });
    lines.push({ text: g.skills.join("  "), color: TERM_COLORS.text });
  }
  lines.push({ text: "", color: TERM_COLORS.text });
  lines.push({ text: `✓ ${summary}`, color: TERM_COLORS.prompt });
  return lines;
}

/** Command and output per flag, built once (the frame loop only reads them: fix.md 2.5). */
const RUNS = new Map<SkillFlag, { command: string; output: TermLine[] }>();
function runFor(flag: SkillFlag) {
  let job = RUNS.get(flag);
  if (!job) {
    job = { command: skillCommand(flag), output: skillLines(flag) };
    RUNS.set(flag, job);
  }
  return job;
}

const TYPE_DELAY = 0.35; // screen clears, a beat, then typing starts
const PER_CHAR = 0.06;
const PER_LINE = 0.11;
// Share of the Skills hold over which scrolling prints the whole run
const SCROLL_SPAN = 0.6;
// Redraws of the terminal canvas (and its texture upload) at most this often (fix.md 2.4)
const REDRAW_INTERVAL = 1 / 30;

/**
 * Laptop raised on an aluminium stand, a terminal open on screen.
 * At the Skills stop the terminal runs the skills command (flag chosen in the Skills panel):
 * it types the command, then prints the output line by line. On arrival the run follows
 * the scroll through the stop's hold, and also plays on by itself, whichever is further
 * along, so stopping never leaves it half printed. A flag picked in the panel re-runs it on
 * its own. Away from the stop it shows its idle session.
 */
export function LaptopOnStand(props: GroupProps) {
  const model = useGlb(MODELS.laptop, { keep: ["Screen"] });
  const screenNode = useMemo(() => model.getObjectByName("Screen") ?? null, [model]);
  const screen = useMemo(() => terminalScreen(), []);

  const run = useRef({
    active: false,
    start: 0,
    flag: "all" as SkillFlag,
    fromFlag: false,
    typed: -1,
    shown: -1,
    lastDraw: -1,
    ...runFor("all"),
  });
  useFrame((state) => {
    const k = stopIndex("skills");
    if (k < 0) return;
    const away = Math.abs(pathProgress() - k);
    const r = run.current;
    const t = state.clock.elapsedTime;
    const flag = useScene.getState().skillFlag;

    // Arriving, or a new flag picked while here: start a fresh run
    if (away < 0.15 && (!r.active || r.flag !== flag)) {
      const job = runFor(flag);
      r.fromFlag = r.active;
      r.active = true;
      r.start = t;
      r.flag = flag;
      r.command = job.command;
      r.output = job.output;
      r.typed = -1;
      r.shown = -1;
    }
    // Well on the way to another stop: back to the idle session
    if (r.active && away > 0.6) {
      r.active = false;
      screen.idle();
      markSceneDirty();
      return;
    }
    if (!r.active) return;

    const { command, output } = r;
    const total = command.length + output.length;
    // Progress in steps (one per character, then one per line): by time, and by scroll
    const elapsed = t - r.start - TYPE_DELAY;
    const typingTime = command.length * PER_CHAR;
    const byTime =
      elapsed < typingTime ? Math.max(0, elapsed / PER_CHAR) : command.length + Math.max(0, (elapsed - typingTime - 0.2) / PER_LINE + 1);
    const byScroll = r.fromFlag ? 0 : Math.min(1, holdProgress("skills") / SCROLL_SPAN) * total;
    const steps = Math.min(total, Math.floor(Math.max(byTime, byScroll)));
    const typed = Math.min(command.length, steps);
    const shown = Math.max(0, steps - command.length);
    const changed = typed !== r.typed || shown !== r.shown;
    // Redraw only when the text changed, at most 30 times a second; the last step always draws
    if (changed && (t - r.lastDraw >= REDRAW_INTERVAL || steps === total)) {
      screen.run(command, typed, output, shown);
      markSceneDirty();
      r.typed = typed;
      r.shown = shown;
      r.lastDraw = t;
    }
    if (shown < output.length || typed !== r.typed || shown !== r.shown) state.invalidate();
  });
  return (
    <group {...props}>
      <primitive object={model} />
      {screenNode &&
        createPortal(
          // The GLB screen is a plane in its node's x-z, facing -y with +z up the lid; turn
          // the terminal plane (x-y, facing +z) onto it and sit it just in front.
          <group rotation={[Math.PI / 2, 0, 0]} position={[0, -0.0003, 0]}>
            <mesh>
              <planeGeometry args={[LAPTOP_SCREEN.w - 0.002, LAPTOP_SCREEN.h - 0.002]} />
              <meshBasicMaterial map={screen.texture} toneMapped={false} />
            </mesh>
            {/* the terminal's faint light; far enough out not to burn a spot on the palm rest */}
            <pointLight position={[0, 0, 0.25]} color="#b8c6ff" intensity={0.025} distance={0.7} decay={2} />
          </group>,
          screenNode,
        )}
    </group>
  );
}

// ───────────────────────────── Desk props ─────────────────────────────
/*
 * Blender models placed as they are. Each sits with its lowest point on the desk (y = 0) and
 * its front toward +z unless noted; the offsets below correct models whose origin is elsewhere.
 */

/*
 * Over-ear headphones, resting the way flat-folding ANC headphones do on a desk: each ear cup
 * swivelled 90° on its yoke so both pads face the same way, then the set laid down pads-first
 * with the headband flat behind. (The model is built upright, standing on its cup rims, which
 * no real pair does.) Every part is a sibling in the GLB, so the cup assemblies are gathered
 * by name onto a pivot at each hinge.
 */
const CUP_PARTS = /^(Arm|Baffle|Cup_Accent|Cup_Plate|Cup_Shell|Ear_Pad|Hinge|Mic)_([LR])/;
// Controls and ports on the cups carry no side suffix: the jack is on the left, the rest right
const CUP_CONTROLS: Record<string, "L" | "R"> = {
  Jack_Hole: "L",
  Jack_Ring: "L",
  ANC_Button: "R",
  Power_Button: "R",
  Status_LED: "R",
  USB_C_Bezel: "R",
  USB_C_Port: "R",
};
const HINGE_X = 0.0805; // yoke axis, either side of centre
const LAY_DOWN = -Math.PI / 2; // about x: headband falls back (-z), pads end up facing down

function foldHeadphones(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const set = root.getObjectByName("Headphones_Root") ?? root; // the parts' common parent
  for (const side of ["L", "R"] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(side === "L" ? -HINGE_X : HINGE_X, 0, 0);
    set.add(pivot);
    pivot.updateMatrixWorld(true);
    const parts = set.children.filter((o) => CUP_PARTS.exec(o.name)?.[2] === side || CUP_CONTROLS[o.name] === side);
    parts.forEach((o) => pivot.attach(o));
    // pads face +x (left cup) and -x (right cup); turn both to face -z, which points down once laid
    pivot.rotation.y = side === "L" ? Math.PI / 2 : -Math.PI / 2;
  }
  // how far to lift the laid-down set so its lowest point sits on the desk
  const probe = new THREE.Group();
  probe.rotation.x = LAY_DOWN;
  probe.add(root);
  probe.updateMatrixWorld(true);
  root.userData.lift = -new THREE.Box3().setFromObject(root).min.y;
  probe.remove(root);
  root.updateMatrixWorld(true);
}

export function Headphones(props: GroupProps) {
  const model = useGlb(MODELS.headphones, { pose: foldHeadphones });
  return (
    <group {...props}>
      <group position={[0, (model.userData.lift as number) ?? 0, 0]} rotation={[LAY_DOWN, 0, 0]}>
        <primitive object={model} />
      </group>
    </group>
  );
}

/** 75% keyboard, knob at the back right (origin at the centre of the base). */
export function Keyboard(props: GroupProps) {
  return <GlbModel url={MODELS.keyboard} {...props} />;
}

/** Cloth pad with the white mouse on it; the mouse's front (wheel end) faces -z. */
export function MouseAndPad(props: GroupProps) {
  return (
    <group {...props}>
      <RoundedBox args={[0.32, 0.003, 0.25]} radius={0.0015} smoothness={2} position={[0, 0.0015, 0]} receiveShadow>
        <meshStandardMaterial color="#1c1b1e" roughness={0.95} />
      </RoundedBox>
      <GlbModel url={MODELS.mouse} position={[0.05, 0.003, 0.02]} rotation={[0, -0.15, 0]} />
    </group>
  );
}

/**
 * Kreo Surge Ultra, face up with the grips toward +z. The model's origin is at the top-front
 * of the shell (it spans y -0.042 to 0.029 and z -0.110 to 0), so it is lifted and centred.
 */
export function Controller(props: GroupProps) {
  return (
    <group {...props}>
      <GlbModel url={MODELS.controller} position={[0, 0.0422, 0.055]} />
    </group>
  );
}

/*
 * OnePlus Pad 3 lying screen up; the pen-magnet edge (the top in landscape) is at -z. Origin
 * at its mid-thickness. A blank display read as a black slab in the dark scene, so it shows a
 * dimmed lock screen: the monitor's wallpaper, centre-cropped from 16:9 to the pad's 1.41:1.
 */
const TABLET_DISPLAY = { w: 0.2736, h: 0.1938 };

export function Tablet(props: GroupProps) {
  const model = useGlb(MODELS.tablet, { keep: ["Pad_Display"] });
  const display = useMemo(() => model.getObjectByName("Pad_Display") ?? null, [model]);
  const lock = useMemo(() => {
    const t = wallpaperTexture();
    const share = TABLET_DISPLAY.w / TABLET_DISPLAY.h / (16 / 9);
    t.repeat.set(share, 1);
    t.offset.set((1 - share) / 2, 0);
    return t;
  }, []);
  return (
    <group {...props}>
      <group position={[0, 0.0055, 0]}>
        <primitive object={model} />
        {display &&
          createPortal(
            // just above the cover glass, facing up, top of the image toward -z
            <mesh position={[0, 0.0004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[TABLET_DISPLAY.w, TABLET_DISPLAY.h]} />
              <meshBasicMaterial map={lock} color="#6b6b6b" toneMapped={false} />
            </mesh>,
            display,
          )}
      </group>
    </group>
  );
}

/** Stylo 2 lying along x, placed on its own so it can sit anywhere. */
export function Stylus(props: GroupProps) {
  return (
    <group {...props}>
      <GlbModel url={MODELS.stylus} position={[0, 0.0044, 0]} />
    </group>
  );
}

/** Wire-mesh pen cup with pens and pencils (origin at the centre of its base). */
export function PenStand(props: GroupProps) {
  return <GlbModel url={MODELS.penstand} {...props} />;
}

// ───────────────────────────── Polaroid ─────────────────────────────

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// The polaroid's photo: fetched with the models, so the scene is ready in one go (fix.md 2.1)
const PROFILE_PHOTO = "/media/profile.webp";
useTexture.preload(PROFILE_PHOTO);
const smooth01 = (x: number) => x * x * (3 - 2 * x);

/**
 * Fig. 1: a polaroid of Bhyresh, leaning back on its own stand.
 *
 * At the About stop it comes alive: as the camera arrives it lifts off the desk and turns
 * to face the viewer, as if picked up; scrolling on through the stop's hold turns it over
 * to show the notes written on the back. Both follow the camera path (utils/scenePath).
 */
export function Polaroid(props: GroupProps) {
  // The Blender stand (backing board, strut, hinge tape). Its own card and placeholder photo
  // are stripped from the file (scripts/assets/strip-polaroid.mjs): the card here is code, so it
  // can carry the real photo, the notes on the back and the pick-up-and-flip motion.
  const stand = useGlb(MODELS.polaroid, { pose: fadeableStand });
  // The stand's meshes, faded out while the card is held up (see fadeableStand)
  const standMeshes = useRef<THREE.Mesh[]>([]);
  useEffect(() => {
    const meshes: THREE.Mesh[] = [];
    stand.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    standMeshes.current = meshes;
  }, [stand]);
  const photo = useTexture(PROFILE_PHOTO);
  const caption = useMemo(() => captionTexture(), []);
  const back = useMemo(() => polaroidBackTexture(), []);
  const invalidate = useThree((s) => s.invalidate);
  const cropped = useMemo(() => {
    const t = photo.clone();
    t.colorSpace = THREE.SRGBColorSpace;
    // The source is 683×1024 with Bhyresh's face at about x 0.40–0.58 and y 0.37–0.53 from
    // the top. Take a square 379 px on a side, centred on the face, from just above the head
    // (0.33) to mid-chest (0.70). Texture offsets are measured from the bottom edge.
    t.repeat.set(379 / 683, 379 / 1024);
    t.offset.set(0.2125, 1 - 0.7);
    t.anisotropy = 8; // seen at a slant on the desk (three clamps to what the GPU supports)
    t.needsUpdate = true;
    return t;
  }, [photo]);

  // Redraw the back in the handwriting font once it has loaded
  useEffect(() => {
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-hand").trim();
    if (!family) return;
    document.fonts
      .load(`64px ${family}`)
      .then(() => {
        back.draw(family);
        markSceneDirty();
        invalidate();
      })
      .catch(() => {});
  }, [back, invalidate]);

  const card = useRef<THREE.Group>(null);
  const motion = useRef({ lift: 0, flip: 0 });
  useFrame((state, dt) => {
    const k = stopIndex("about");
    if (k < 0 || !card.current) return;
    const lift = smooth01(clamp01(1 - Math.abs(pathProgress() - k) / 0.5));
    const flip = smooth01(clamp01((holdProgress("about") - 0.15) / 0.35));
    const m = motion.current;
    const ease = 1 - Math.exp(-Math.min(dt, 1 / 30) * 5); // capped: see the camera rig
    m.lift += (lift - m.lift) * ease;
    m.flip += (flip - m.flip) * ease;

    // picked up: drawn straight toward the About camera (so the card, being larger than the
    // stand's board, keeps it hidden), a little more upright, slightly askew
    card.current.position.set(0, CARD_REST[1] + m.lift * LIFT[1], CARD_REST[2] + m.lift * LIFT[2]);
    card.current.rotation.set(-CARD_TILT + m.lift * 0.1, m.flip * Math.PI, -m.lift * 0.06);
    // the stand fades as the card comes up, so turning the card never shows a dark board behind it
    fadeStand(standMeshes.current, 1 - m.lift);
    if (Math.abs(lift - m.lift) > 1e-4 || Math.abs(flip - m.flip) > 1e-4) {
      markSceneDirty();
      state.invalidate();
    }
  });

  return (
    <group {...props}>
      <primitive object={stand} />
      <group ref={card} rotation={[-CARD_TILT, 0, 0]} position={CARD_REST}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[CARD_W, CARD_H, 0.0015]} />
          <meshStandardMaterial color="#f4f1ea" roughness={0.85} />
        </mesh>
        <mesh position={[0, IMG_Y, 0.0009]}>
          <planeGeometry args={[IMG, IMG]} />
          <meshStandardMaterial map={cropped} roughness={0.4} />
        </mesh>
        <mesh position={[0, IMG_Y - IMG / 2 - 0.0105, 0.0009]}>
          <planeGeometry args={[IMG, 0.019]} />
          <meshStandardMaterial map={caption} roughness={0.9} />
        </mesh>
        {/* the back, with notes in ink */}
        <mesh position={[0, 0, -0.0009]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[CARD_W, CARD_H]} />
          <meshStandardMaterial map={back.texture} roughness={0.9} />
        </mesh>
      </group>
    </group>
  );
}

// Real instant-film proportions: 88 × 107 mm card, 79 mm square image, wide bottom border
const CARD_W = 0.088;
const CARD_H = 0.107;
const IMG = 0.079;
const IMG_Y = CARD_H / 2 - 0.006 - IMG / 2; // 6 mm top border
// At rest the card leans back 12° against the stand's board, bottom edge on the desk at z = 0
// (the GLB card's place): centre half a card up the slope, nudged back by half its thickness.
const CARD_TILT = (12 * Math.PI) / 180;
/*
 * The stand's board is dark and only a little smaller than the card, so with the card held up
 * and turning it read as a black slab. Its materials are given their own copies, set up to
 * fade, so the stand can disappear while the card is lifted (and return as it is set down).
 */
function fadeableStand(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    mesh.material = mesh.material.clone();
    mesh.material.transparent = true;
  });
}
function fadeStand(meshes: THREE.Mesh[], opacity: number) {
  // index loop: runs every frame, and for...of creates an iterator
  for (let i = 0; i < meshes.length; i++) {
    (meshes[i].material as THREE.Material).opacity = opacity;
    meshes[i].visible = opacity > 0.02;
  }
}
// How far, and which way, the card comes up off its stand at the About stop: 7 cm along the
// line from the card to the About camera, in the polaroid's own frame (it sits at
// (0.97, 0, -0.36) turned -0.3 rad; the camera rests at (0.829, 0.204, 0.109)). Lifting it
// straight up instead uncovered the black board behind it.
const LIFT: V3 = [0, 0.07 * 0.291, 0.07 * 0.957];
const CARD_REST: V3 = [
  0,
  0.0006 + (CARD_H / 2) * Math.cos(CARD_TILT) - 0.00075 * Math.sin(CARD_TILT),
  -(CARD_H / 2) * Math.sin(CARD_TILT) - 0.00075 * Math.cos(CARD_TILT),
];
