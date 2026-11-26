import { create } from "zustand";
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
type Theme = "dark" | "light";

interface SceneState {
  /** Section currently in view (set by its ScrollTrigger) */
  stop: StopId;
  /** Stops present on the page, in DOM order, and the scroll position where each one starts */
  stops: StopId[];
  anchors: number[];
  /** Active project on the monitor (fix.md Phase 6) */
  project: number;
  /** Assets loaded and shaders compiled; the scene draws nothing before this */
  ready: boolean;
  /** Loading progress of the scene's assets, 0–100 (for the preloader bar) */
  progress: number;
  /** The page has been revealed (preloader gone, or none this visit): entrance animations start */
  revealed: boolean;
  theme: Theme;
  tier: PerfTier;
  dpr: number;
  /** Flag picked in the Skills panel; the laptop terminal runs the same command */
  skillFlag: SkillFlag;
  /** What the visitor has typed in the Feedback box; the tablet writes it out by hand */
  feedback: string;
  /** performance.now() of the last edit, so the pen knows when the visitor is mid-sentence */
  feedbackAt: number;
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
  theme: "dark",
  tier: "high",
  dpr: 1.5,
  skillFlag: "all",
  feedback: "",
  feedbackAt: 0,
  set: (p) => set(p),
}));

/** Scroll position, written by ScrollTrigger (scroll/setupScroll.ts). Never React state. */
export const scrollRef = { y: 0, progress: 0, velocity: 0 };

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

export function setTheme(theme: Theme) {
  const root = document.documentElement;
  // like next-themes' disableTransitionOnChange: no colour transitions mid-switch
  const freeze = document.createElement("style");
  freeze.textContent = "*,*::before,*::after{transition:none!important}";
  document.head.appendChild(freeze);
  root.classList.remove("dark", "light");
  root.classList.add(theme);
  root.style.colorScheme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // storage blocked: the choice lasts for this page view
  }
  useScene.setState({ theme });
  void getComputedStyle(root).opacity; // flush styles with transitions off
  requestAnimationFrame(() => freeze.remove());
}

if (typeof document !== "undefined") {
  useScene.setState({ theme: document.documentElement.classList.contains("light") ? "light" : "dark" });
}
