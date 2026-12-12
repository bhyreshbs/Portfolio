import { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { holdProgress, pathProgress, stopIndex } from "@/utils/scenePath";
import { cameraJump, markSceneDirty, useScene } from "@/state/sceneStore";
import { skillCommand, skillOutput, type SkillFlag } from "@/utils/skillsTerminal";
import { handwritingScreen, terminalScreen, TERM_COLORS, type TermLine } from "./textures";
import { MonitorPicture } from "./monitorScreen";
import { modelUrl, useBaked, useModelTheme, useScreenGeometry, type ModelName } from "./models";
import { SweepIn, useSweepOut, useSweeping } from "./themeSweep";
import { CARD, STYLUS, TABLET_SCREEN, type V3 } from "./layout";

/*
 * Bhyresh's desk, baked in Blender (scripts/assets/bake.py): the room, the floor, the desk and everything on
 * it arrive as five unlit meshes whose lighting (the monitor's bar, the screens' glow, the
 * shadows) is already in their textures. Units are metres, the desktop is y = 0, +z points at the
 * viewer. Only what moves or shows live content is separate:
 *   - the monitor, laptop and tablet displays (screens.glb: canvas textures drawn here),
 *   - the stylus (lifts off the desk to write feedback on the tablet),
 *   - the polaroid card (is picked up and turned over at the About stop).
 */

/** The set itself: room, floor, desk + chargers, the tech on the desk, and the loose items. */
export function BakedDesk() {
  const theme = useModelTheme();
  const room = useBaked(modelUrl("room", theme));
  const floor = useBaked(modelUrl("floor", theme));
  const desk = useBaked(modelUrl("desk", theme));
  const tech = useBaked(modelUrl("tech", theme));
  const items = useBaked(modelUrl("items", theme));
  useSweepOut(room);
  useSweepOut(floor);
  useSweepOut(desk);
  useSweepOut(tech);
  useSweepOut(items);
  const sweeping = useSweeping();
  return (
    <>
      <primitive object={room} />
      <primitive object={floor} />
      <primitive object={desk} />
      <primitive object={tech} />
      <primitive object={items} />
      {/* a theme change: the other set, loading on its own so the desk stays up meanwhile */}
      {sweeping && (
        <Suspense fallback={null}>
          {SET.map((name) => (
            <SweepIn key={name} name={name} />
          ))}
        </Suspense>
      )}
    </>
  );
}
const SET: ModelName[] = ["room", "floor", "desk", "tech", "items"];

// ───────────────────────────── Monitor ─────────────────────────────

/** The exported screens have their UVs running top to bottom (glTF); canvas textures run bottom to top. */
function flipV<T extends THREE.Texture>(t: T): T {
  t.repeat.set(1, -1);
  t.offset.set(0, 1);
  return t;
}

/**
 * The monitor's picture (monitorScreen.ts): the wallpaper until the camera lands on the monitor,
 * then it slides up and the Work section's projects take the screen, one per step of the scroll.
 */
export function MonitorScreen() {
  const geometry = useScreenGeometry("screen_monitor");
  // suspends like the models, so the scene is "ready" only with the wallpaper in place
  const wallpaper = useLoader(THREE.ImageLoader, "/media/wallpaper.webp");
  const picture = useMemo(() => new MonitorPicture(wallpaper), [wallpaper]);
  useEffect(() => () => picture.dispose(), [picture]);
  // the project pictures are for the Work stop: fetched once the desk is up, not alongside it
  const ready = useScene((s) => s.ready);
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => picture.preload(gl), 1500);
    return () => clearTimeout(t);
  }, [ready, picture, gl]);

  useFrame(() => {
    const k = stopIndex("work");
    // open while the camera is at the Work stop (not on the way in or out)
    const open = k >= 0 && Math.abs(pathProgress() - k) < 0.04;
    if (picture.update(performance.now(), open, useScene.getState().project)) markSceneDirty();
  });

  if (!geometry) return null;
  return (
    <mesh name="screen_monitor" geometry={geometry} material={picture.material} />
  );
}

// ─────────────────────── Laptop terminal ───────────────────────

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
// How far from the Skills stop (in stops) the terminal starts to fill in, as the camera flies toward it
const APPROACH = 0.6;

/**
 * The laptop's screen: a terminal. At the Skills stop it runs the skills command (flag chosen in
 * the Skills panel): it types the command, then prints the output line by line. It fills in as the
 * camera flies in (so it follows the scroll, complete as the camera lands), then follows the scroll
 * through the stop's hold, and also plays on by itself once landed, whichever is further along, so
 * stopping at the stop never leaves it half printed. A flag picked in the panel re-runs it on its
 * own. Away from the stop it shows its idle session.
 */
export function LaptopScreen() {
  const geometry = useScreenGeometry("screen_laptop");
  const screen = useMemo(() => {
    const s = terminalScreen();
    flipV(s.texture);
    return s;
  }, []);

  const run = useRef({
    active: false,
    start: 0,
    flag: "all" as SkillFlag,
    fromFlag: false,
    inFlight: false, // the run began while the camera was still flying in: it follows the scroll
    reached: 0, // the furthest the approach has got (0 to 1), kept when the camera moves on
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

    // Arriving, or a new flag picked while here: start a fresh run. After a navigation jump,
    // wait for the camera to land first, so the typing and its redraws don't share the flight
    if (away < APPROACH && (!r.active || r.flag !== flag) && !cameraJump.pending && !cameraJump.active) {
      const job = runFor(flag);
      r.fromFlag = r.active;
      r.inFlight = !r.active && away > 0.3;
      r.reached = 0;
      r.active = true;
      r.start = -1; // the clock starts when the camera has landed (below)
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
    if (r.start < 0 && away < 0.15) r.start = t;

    const { command, output } = r;
    const total = command.length + output.length;
    // Progress in steps (one per character, then one per line): by time, and by scroll
    const elapsed = r.start < 0 ? -1 : t - r.start - TYPE_DELAY;
    const typingTime = command.length * PER_CHAR;
    const byTime =
      elapsed < typingTime ? Math.max(0, elapsed / PER_CHAR) : command.length + Math.max(0, (elapsed - typingTime - 0.2) / PER_LINE + 1);
    const byScroll = r.fromFlag ? 0 : Math.min(1, holdProgress("skills") / SCROLL_SPAN) * total;
    // on the way in the run follows the camera: empty at the start of the approach, complete on landing
    r.reached = Math.max(r.reached, Math.min(1, Math.max(0, (APPROACH - away) / APPROACH)));
    const byApproach = r.inFlight ? r.reached * total : 0;
    const steps = Math.min(total, Math.floor(Math.max(byTime, byScroll, byApproach)));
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

  if (!geometry) return null;
  return (
    <mesh name="screen_laptop" geometry={geometry}>
      <meshBasicMaterial map={screen.texture} toneMapped={false} />
    </mesh>
  );
}

// ───────────────────────────── Tablet and stylus ─────────────────────────────

/*
 * The display is the Feedback page: ruled paper on which the stylus writes whatever the
 * visitor types, as they type it (textures.ts handwritingScreen). The stylus rests on the desk
 * until the camera reaches the Feedback stop, then lifts onto the page, follows the end of the
 * writing, touches down while words are being written and hovers when the visitor pauses.
 */
const PAGE_PX = { w: 1280, h: 907 }; // handwritingScreen's canvas
const PAGE_LIFT = 0.0006; // the nib rests this far above the glass
const HOVER = 0.016; // how far above the page the nib waits while the visitor pauses
const v3 = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);

export function TabletWithPen() {
  const geometry = useScreenGeometry("screen_tablet");
  const hand = useMemo(() => {
    const h = handwritingScreen();
    flipV(h.texture);
    return h;
  }, []);
  const pen = useBaked(modelUrl("stylus", useModelTheme()));
  useSweepOut(pen);
  const sweeping = useSweeping();
  const penGroup = useRef<THREE.Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const mem = useRef({
    shown: 0, // characters written so far (fractional: the one being written is part-inked)
    appear: 0, // 0 = pen on the desk, 1 = pen at the page
    touch: 0, // 0 = hovering, 1 = nib on the page
    nx: 0,
    ny: 0,
    drawnText: "\u0000",
    scrolling: false,
    font: "cursive",
    fontDirty: true,
    started: false,
  });
  // the page's axes and the pen's rest pose, built once
  const fixed = useMemo(() => {
    const right = v3(TABLET_SCREEN.right);
    const up = v3(TABLET_SCREEN.up);
    const normal = v3(TABLET_SCREEN.normal);
    // nib → tail: up off the page, leaning back over the writer's right hand (the writer sits at the bottom of the page)
    const tail = right.clone().multiplyScalar(0.62).addScaledVector(normal, 0.75).addScaledVector(up, -0.22).normalize();
    return {
      right,
      up,
      normal,
      tail,
      center: v3(TABLET_SCREEN.center),
      restPos: v3(STYLUS.position),
      restQ: new THREE.Quaternion(...STYLUS.quaternion),
    };
  }, []);
  // scratch objects reused every frame
  const tmp = useRef({
    nib: new THREE.Vector3(),
    origin: new THREE.Vector3(),
    x: new THREE.Vector3(),
    y: new THREE.Vector3(),
    z: new THREE.Vector3(),
    m: new THREE.Matrix4(),
    writeQ: new THREE.Quaternion(),
  });

  // the handwriting font (Caveat, --font-hand) is loaded lazily: redraw once it is there
  useEffect(() => {
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-hand").trim();
    if (!family) return;
    document.fonts
      .load(`66px ${family}`)
      .then(() => {
        mem.current.font = family;
        mem.current.fontDirty = true;
        invalidate();
      })
      .catch(() => {});
  }, [invalidate]);

  useFrame((state, dt) => {
    const m = mem.current;
    const t = tmp.current;
    const step = Math.min(dt, 0.25); // real time: a slow frame must not slow the pen down
    const { feedback: text, feedbackAt } = useScene.getState();
    const k = stopIndex("feedback");

    // 1. is the camera at the Feedback stop? (the pen only comes out for it)
    const at = k >= 0 && Math.abs(pathProgress() - k) < 0.45 ? 1 : 0;
    const appearBefore = m.appear;
    m.appear += (at - m.appear) * (1 - Math.exp(-step * 4.5));
    if (Math.abs(at - m.appear) < 0.002) m.appear = at;

    // 2. write: the stylus catches up with the typing. A burst of text (a paste) is written
    // faster, so the page is never far behind; deleting clears the ink at once.
    const length = hand.length(text);
    if (m.shown > length) m.shown = length;
    let writing = false;
    if (m.shown < length && m.appear > 0.5) {
      const speed = Math.max(18, (length - m.shown) * 3.2); // characters per second
      m.shown = Math.min(length, m.shown + speed * step);
      writing = true;
    } else if (m.shown < length) {
      m.shown = length; // text that was already there while the pen was away is simply on the page
    }

    // 3. redraw the page when something about it changed
    const changed = writing || m.scrolling || text !== m.drawnText || m.fontDirty;
    const tip = hand.draw(text, m.shown, m.font, changed ? step : 0, changed);
    if (changed) {
      m.scrolling = tip.scrolling;
      m.drawnText = text;
      m.fontDirty = false;
      markSceneDirty();
    }
    if (!m.started) {
      m.nx = tip.x;
      m.ny = tip.y;
      m.started = true;
    }
    // the nib follows the end of the writing, quickly but not in jumps
    const follow = 1 - Math.exp(-step * 28);
    m.nx += (tip.x - m.nx) * follow;
    m.ny += (tip.y - m.ny) * follow;

    // 4. the pen: on the desk, or at the page
    const pausing = performance.now() - feedbackAt > 700;
    const wantTouch = m.appear > 0.6 && (writing || !pausing) && length > 0 ? 1 : 0;
    m.touch += (wantTouch - m.touch) * (1 - Math.exp(-step * 16));

    const group = penGroup.current;
    if (group) {
      const a = m.appear * m.appear * (3 - 2 * m.appear);
      // nib position on the page (canvas pixels -> metres along the page's right/up), lifted off the glass
      const jitter = m.touch > 0.5 && writing ? Math.sin(state.clock.elapsedTime * 63) * 0.00035 : 0;
      const fx = (m.nx / PAGE_PX.w - 0.5) * TABLET_SCREEN.width + jitter;
      const fy = (0.5 - m.ny / PAGE_PX.h) * TABLET_SCREEN.height + jitter;
      t.nib
        .copy(fixed.center)
        .addScaledVector(fixed.right, fx)
        .addScaledVector(fixed.up, fy)
        .addScaledVector(fixed.normal, PAGE_LIFT + (1 - m.touch) * HOVER);
      t.origin.copy(t.nib).addScaledVector(fixed.tail, STYLUS.halfLength);
      // orientation: the pen's x axis runs tail → nib, with its y kept roughly up
      t.x.copy(fixed.tail).negate();
      t.y.set(0, 1, 0).addScaledVector(t.x, -t.x.y).normalize();
      t.z.crossVectors(t.x, t.y);
      t.writeQ.setFromRotationMatrix(t.m.makeBasis(t.x, t.y, t.z));

      group.position.copy(fixed.restPos).lerp(t.origin, a);
      group.position.y += Math.sin(Math.PI * a) * 0.07; // lifted off the desk, not dragged along it
      group.quaternion.copy(fixed.restQ).slerp(t.writeQ, a);
      if (a !== appearBefore || writing) markSceneDirty();
    }

    // keep drawing while anything is still moving
    const settled =
      Math.abs(m.appear - at) < 0.002 && Math.abs(m.touch - wantTouch) < 0.002 && !writing && !m.scrolling;
    if (!settled) state.invalidate();
  });

  return (
    <>
      {geometry && (
        <mesh name="screen_tablet" geometry={geometry}>
          <meshBasicMaterial map={hand.texture} color="#b9b9b9" toneMapped={false} />
        </mesh>
      )}
      <group ref={penGroup} position={STYLUS.position} quaternion={STYLUS.quaternion}>
        <primitive object={pen} />
        {sweeping && (
          <Suspense fallback={null}>
            <SweepIn name="stylus" />
          </Suspense>
        )}
      </group>
    </>
  );
}

// ───────────────────────────── Polaroid ─────────────────────────────

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth01 = (x: number) => x * x * (3 - 2 * x);

/**
 * How far, and which way, the card comes up off its stand at the About stop: 7 cm along the line
 * from the card to the About camera (see POSES.about in Scene.tsx), so it comes toward the viewer.
 */
export const CARD_LIFT: V3 = [-0.02, 0.0206, 0.0644];
/** Extra rise and forward move at the middle of the turn (none at its ends), so the card's edges
 *  clear the stand's side panels while it is edge-on to them */
const CARD_TURN_CLEAR: V3 = [0, 0.045, 0.045];

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

/**
 * The polaroid of Bhyresh, leaning back on its own stand (the stand is part of the baked set).
 *
 * At the About stop it comes alive: as the camera arrives it lifts off the desk and turns
 * to face the viewer, as if picked up; scrolling on through the stop's hold turns it over
 * to show the notes written on the back. Both follow the camera path (utils/scenePath). The
 * photo, the paper and the notes are all in the card's texture (scripts/assets/polaroid-card.py).
 */
export function Polaroid() {
  const card = useBaked(modelUrl("card", "dark"));
  const group = useRef<THREE.Group>(null);
  const motion = useRef({ lift: 0, flip: 0 });
  const q = useMemo(
    () => ({
      rest: new THREE.Quaternion(...CARD.quaternion),
      rx: new THREE.Quaternion(),
      ry: new THREE.Quaternion(),
      rz: new THREE.Quaternion(),
    }),
    [],
  );

  useFrame((state, dt) => {
    const k = stopIndex("about");
    if (k < 0 || !group.current) return;
    const p = pathProgress();
    const hold = holdProgress("about");
    // Picked up as the camera arrives, turned over during the hold, and put back while the camera
    // is still on it (not during the flight to Skills, which put a second motion in the camera move).
    // Putting back happens in order: first turned the right way up while still held up, then set
    // down. Lowering and turning at once swung the card's edges through the stand's side panels.
    const unturn = 1 - smooth01(clamp01((hold - 0.76) / 0.12));
    const setDown = 1 - smooth01(clamp01((hold - 0.9) / 0.1));
    const lift = p > k + 1e-3 ? 0 : Math.min(smooth01(clamp01(1 - (k - p) / 0.5)), setDown);
    const flip = p > k + 1e-3 ? 0 : smooth01(clamp01((hold - 0.15) / 0.35)) * unturn;
    const m = motion.current;
    const ease = 1 - Math.exp(-Math.min(dt, 1 / 30) * 5); // capped: see the camera rig
    m.lift += (lift - m.lift) * ease;
    m.flip += (flip - m.flip) * ease;

    // Whatever the scroll does (the two ease separately), a card part way through its turn is held
    // fully up, and rises and comes forward a little more at mid-turn, where it is widest front to
    // back: its edges clear the stand's panels.
    const turning = Math.sin(Math.PI * clamp01(m.flip));
    const held = Math.max(m.lift, Math.min(1, turning * 3));

    // picked up: drawn toward the About camera, a little more upright, slightly askew; then turned over
    // about its own upright axis. (rest * Rx * Ry * Rz: the turn happens in the card's own frame.)
    group.current.position.set(
      CARD.position[0] + held * CARD_LIFT[0],
      CARD.position[1] + held * CARD_LIFT[1] + turning * CARD_TURN_CLEAR[1],
      CARD.position[2] + held * CARD_LIFT[2] + turning * CARD_TURN_CLEAR[2],
    );
    group.current.quaternion
      .copy(q.rest)
      .multiply(q.rx.setFromAxisAngle(AXIS_X, held * 0.1))
      .multiply(q.ry.setFromAxisAngle(AXIS_Y, m.flip * Math.PI))
      .multiply(q.rz.setFromAxisAngle(AXIS_Z, -held * 0.06));
    if (Math.abs(lift - m.lift) > 1e-4 || Math.abs(flip - m.flip) > 1e-4) {
      markSceneDirty();
      state.invalidate();
    }
  });

  return (
    <group ref={group} position={CARD.position} quaternion={CARD.quaternion}>
      <primitive object={card} />
    </group>
  );
}
