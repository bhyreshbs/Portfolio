import { create } from "zustand";
import { notify } from "@/state/notices";
import type { PerfTier } from "@/utils/lowEnd";
import type { SkillFlag } from "@/utils/skillsTerminal";

/*
 * One shared store for the page and the 3D scene (fix.md 1.4). It replaces the module-level
 * stores that used to live in utils/scenePath.ts (stops and anchors), utils/skillsTerminal.ts
 * (the skills flag) and utils/sceneDirty.ts (the change counter).
 *
 * Rule: React may subscribe to anything in `useScene`; those values change rarely. Values that
 * change every frame (scroll position, the scene change counter) live in the plain refs below
 * and are read in useFrame or rAF callbacks, so they never trigger a React render.
 */

/** Camera stops on the page, in order. fix.md Phase 5 adds "keyboard" and "play". */
export type StopId = "desk" | "about" | "skills" | "work" | "feedback" | "contact";
export type Theme = "dark" | "light";
export type BuildState = "off" | "preparing" | "ready" | "playing" | "done";

interface SceneState {
  /** Section currently in view (set by its ScrollTrigger) */
  stop: StopId;
  /** Stops present on the page, in DOM order, and the scroll position where each one starts */
  stops: StopId[];
  anchors: number[];
  /** Project the Work section is on (its list and the monitor follow it) */
  project: number;
  /** Assets loaded and shaders compiled; the scene draws nothing before this */
  ready: boolean;
  /** Loading progress of the scene's assets, 0–100 (for the preloader bar) */
  progress: number;
  /** The page has been revealed (preloader gone, or none this visit): entrance animations start */
  revealed: boolean;
  /**
   * The first-visit build intro (workbench/construct.ts): the room draws itself in lines, then its
   * surfaces fill in. "off" when it won't play (later visits, the lite tier, a failure),
   * "preparing" while its edge lines and materials are made, "ready" once the visitor can enter,
   * "playing" from the moment they do, "done" after.
   */
  build: BuildState;
  /** The page's theme (the class on <html>) */
  theme: Theme;
  /** The baked set on the desk. Follows `theme`, at the end of the theme sweep (workbench/themeSweep.tsx) */
  modelTheme: Theme;
  /**
   * A theme change on its way: the other set is loading, then compiling ("arming"), then the daylight (or
   * dusk) crosses the room ("running"). `instant` for reduced motion: same steps, no sweep.
   */
  themeSweep: null | { to: Theme; phase: "loading" | "arming" | "running"; instant: boolean };
  tier: PerfTier;
  dpr: number;
  /** Flag picked in the Skills panel; the laptop terminal runs the same command */
  skillFlag: SkillFlag;
  /** What the visitor has typed in the Feedback box; the tablet writes it out by hand */
  feedback: string;
  /** performance.now() of the last edit, so the pen knows when the visitor is mid-sentence */
  feedbackAt: number;
  /**
   * Why the 3D desk isn't showing: it couldn't be downloaded (a page over the site, see
   * StatusPages), the browser has no WebGL, or it failed some other way (both a notice)
   */
  sceneError: null | "network" | "webgl" | "scene";
  /** The visitor chose to carry on without the desk after a network error */
  sceneErrorDismissed: boolean;
  set: (p: Partial<Omit<SceneState, "set">>) => void;
}

export const useScene = create<SceneState>((set) => ({
  stop: "desk",
  stops: [],
  anchors: [],
  project: 0,
  ready: false,
  progress: 0,
  revealed: false,
  build: "off",
  theme: "dark",
  modelTheme: "dark",
  themeSweep: null,
  tier: "high",
  dpr: 1.5,
  skillFlag: "all",
  feedback: "",
  feedbackAt: 0,
  sceneError: null,
  sceneErrorDismissed: false,
  set: (p) => set(p),
}));

/** Scroll position, written by ScrollTrigger (scroll/setupScroll.ts). Never React state. */
export const scrollRef = { y: 0, progress: 0, velocity: 0 };

/**
 * A navigation jump (utils/scenePath scrollToStop). The scroll position goes straight to the
 * stop; the camera (Rig in Scene) then flies there on a timed path of its own instead of
 * following the scroll, so it never passes the stops in between. `pending` until the Rig picks
 * it up, `active` while the flight runs. `y` is the scroll position the jump went to.
 */
export const cameraJump = { pending: false, active: false, y: 0, at: 0 };

/*
 * Change counter for things in the 3D scene that change without the camera moving (the laptop
 * terminal printing, the polaroid lifting or turning, a texture redrawn). The at-rest
 * anti-aliasing blends many frames of a still scene, so it restarts whenever this moves.
 * Bumped from useFrame, so it is a ref, not store state.
 */
const frame = { version: 0 };
export const markSceneDirty = () => {
  frame.version++;
};
export const sceneVersion = () => frame.version;

/**
 * Frames the 3D scene actually drew (bumped by the renderer). The frame-time monitor in
 * utils/lowEnd only judges stretches where the scene was drawing: an idle page (on-demand
 * rendering) says nothing about how heavy the scene is.
 */
export const renderStats = { frames: 0 };

// ───────────────────────────── Theme ─────────────────────────────

/*
 * Replaces next-themes. index.html sets the class before first paint from localStorage
 * (same "theme" key next-themes used, so returning visitors keep their choice). The store
 * starts at "dark" on the server and in the first client render, so hydration matches, then
 * takes the real value.
 */
const THEME_KEY = "theme";

/**
 * Whether the light theme is live (the daylight bake is in public/models/v2/light). Set to false to hide it
 * again: asking for it then shows a "coming soon" notice and changes nothing (index.html applies a saved
 * light choice before first paint, so stop it there too).
 */
export const LIGHT_THEME_READY = true;

let sweepSerial = 0;

export function setTheme(theme: Theme) {
  if (theme === "light" && !LIGHT_THEME_READY) {
    notify({
      id: "light-theme",
      tone: "dev",
      label: "Coming soon",
      text: "The light theme is under development. The 3D desk is only lit for night so far, so the site stays dark for now.",
      ttl: 6000,
    });
    return;
  }
  const state = useScene.getState();
  if (state.themeSweep || theme === state.theme) return; // one change at a time
  // no desk to sweep (still loading, or failed): the page changes now and the desk loads in its new set
  if (!state.ready || state.sceneError) {
    applyTheme(theme, 0);
    useScene.setState({ modelTheme: theme });
    return;
  }
  const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sweep = { to: theme, phase: "loading", instant } as const;
  useScene.setState({ themeSweep: sweep });
  const serial = ++sweepSerial;
  // if the desk goes away meanwhile (lost WebGL, a failed download), change at once rather than hang
  window.setTimeout(() => {
    const now = useScene.getState().themeSweep;
    if (serial !== sweepSerial || !now || now.phase === "running") return;
    applyTheme(theme, 0);
    useScene.setState({ modelTheme: theme, themeSweep: null });
  }, 12000);
}

/** Set by the theme sweep (themeSweep.tsx): start downloading the other theme's models, a switch being likely. */
export const themeHooks: { preload: null | (() => void) } = { preload: null };

/**
 * Puts the theme on the page: the class on <html>, the saved choice, the store. With `fade` (ms) the section
 * panels dip out and back over that time and the theme changes at the middle, while they are hidden (the theme
 * sweep calls it as the new light starts across the room); without, it changes at once. Either way the change
 * itself holds transitions off (like next-themes' disableTransitionOnChange).
 */
export function applyTheme(theme: Theme, fade: number) {
  const root = document.documentElement;
  const swap = () => {
    // all at once, no transitions (the panels are hidden at this moment); only the scrim behind them fades
    const hold = document.createElement("style");
    hold.textContent = "*,*::before,*::after{transition:none!important}";
    document.head.appendChild(hold);
    root.classList.remove("dark", "light");
    root.classList.add(theme);
    root.style.colorScheme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // storage blocked: the choice lasts for this page view
    }
    useScene.setState({ theme });
    void getComputedStyle(root).opacity; // flush styles under the hold
    requestAnimationFrame(() => hold.remove());
  };
  if (!fade) return swap();
  // the dark scrim behind the left panel (Workbench) leaves with the daylight from the start, and returns with the night
  // from the middle, as the night ink comes back over it
  const scrim = document.createElement("style");
  scrim.textContent =
    theme === "light"
      ? `[data-theme-scrim]{transition:opacity ${Math.round(fade * 0.6)}ms cubic-bezier(.4,0,.2,1)!important;opacity:0!important}`
      : `[data-theme-scrim]{transition:opacity ${Math.round(fade / 2)}ms cubic-bezier(.4,0,.2,1)!important}`;
  document.head.appendChild(scrim);
  root.style.setProperty("--theme-fade", `${fade}ms`);
  root.classList.add("theme-fading"); // the panels dip out and back in (globals.css)
  window.setTimeout(swap, fade / 2);
  window.setTimeout(() => {
    scrim.remove();
    root.classList.remove("theme-fading");
    root.style.removeProperty("--theme-fade");
  }, fade + 50);
}

if (typeof document !== "undefined") {
  const start = document.documentElement.classList.contains("light") ? "light" : "dark";
  useScene.setState({ theme: start, modelTheme: start });
}
