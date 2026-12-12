import { useEffect, useRef } from "react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionStyle,
  type MotionValue,
} from "framer-motion";
import { scrollToStop } from "@/utils/scenePath";
import { useEntrance } from "@/utils/visited";

const NAME = "Bhyresh BS";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Progress (0–1, smoothstepped) of `v` through the window [from, to]. */
const win = (v: number, from: number, to: number) => {
  const x = clamp01((v - from) / (to - from));
  return x * x * (3 - 2 * x);
};
type Range = [number, number];

/*
 * Two clocks drive the hero:
 *   t  load time, 0 → 1 once the preloader is gone
 *   s  scroll progress through the pin (0 → 1 over 80vh)
 *
 * Exit order on scroll, so each piece has a counterpart landing in the navbar:
 *   text   0.00 – 0.10
 *   name   0.17 – 0.64   → letters leave in a wave, then the name appears in the navbar
 *
 * All scroll-linked values use the function form of useTransform on purpose: the array
 * form is handed to the browser's native scroll timeline, which behaves differently
 * between Chrome versions.
 */
const TEXT_EXIT: Range = [0, 0.1];
const NAME_EXIT_START = 0.17;
const LETTER_STAGGER = 0.035;
const LETTER_SPAN = 0.15;

/** Fade and rise in on load, fade and lift out on scroll. */
function useReveal(t: MotionValue<number>, s: MotionValue<number>, enter: Range, exit: Range, rise = 12) {
  const both = [t, s] as MotionValue<number>[];
  const opacity = useTransform(both, ([tv, sv]: number[]) => win(tv, ...enter) * (1 - win(sv, ...exit)));
  const y = useTransform(both, ([tv, sv]: number[]) => (1 - win(tv, ...enter)) * rise - win(sv, ...exit) * 16);
  return { opacity, y };
}

function Letter({ char, index, t, s }: { char: string; index: number; t: MotionValue<number>; s: MotionValue<number> }) {
  const enter: Range = [0.08 + index * 0.03, 0.08 + index * 0.03 + 0.3];
  const exitStart = NAME_EXIT_START + index * LETTER_STAGGER;
  const both = [t, s] as MotionValue<number>[];
  const opacity = useTransform(both, ([tv, sv]: number[]) => win(tv, ...enter) * (1 - win(sv, exitStart, exitStart + LETTER_SPAN)));
  const y = useTransform(both, ([tv, sv]: number[]) => (1 - win(tv, ...enter)) * 24 - win(sv, exitStart, exitStart + LETTER_SPAN) * 40);

  return (
    <motion.span style={{ opacity, y, width: char === " " ? "0.22em" : undefined }} className="inline-block will-change-transform">
      {char}
    </motion.span>
  );
}

/**
 * First screen: the text over the 3D Workbench (components/workbench). On scroll the pieces
 * leave one by one while the navbar picks up the photo and the name (see LiquidNav).
 */
export default function CinematicHero() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress: raw } = useScroll({ target: ref, offset: ["start start", "end end"] });
  // Smooths a single wheel notch (~100px at once) so the exit eases instead of snapping
  const s = useSpring(raw, { stiffness: 70, damping: 24, mass: 0.6, restDelta: 0.0005 });

  const t = useMotionValue(0);
  // The text enters once the page is revealed, a beat into the desk's fade: 0.45 s into the loading
  // screen's fade on a first visit, 0.35 s on later ones (no loading screen then)
  const { show, delay } = useEntrance(0.45, 0.35);
  useEffect(() => {
    if (reduce) {
      t.set(1);
      return;
    }
    if (!show) return;
    const controls = animate(t, 1, { duration: 1.8, delay, ease: "linear" });
    return () => controls.stop();
  }, [t, reduce, show, delay]);

  const role = useReveal(t, s, [0.05, 0.4], TEXT_EXIT);
  const lede = useReveal(t, s, [0.4, 0.75], TEXT_EXIT);
  const actions = useReveal(t, s, [0.5, 0.85], TEXT_EXIT);
  // the daylight paper card behind the text (globals.css): in with the text, out with the last letter of the name
  const nameGone = NAME_EXIT_START + (NAME.length - 1) * LETTER_STAGGER + LETTER_SPAN;
  const card = useTransform([t, s] as MotionValue<number>[], ([tv, sv]: number[]) => win(tv, 0, 0.4) * (1 - win(sv, NAME_EXIT_START, nameGone)));


  return (
    // The 80vh pin gives the exit room; the negative margin lets About rise in as the hero leaves
    <section id="hero" data-stop="desk" ref={ref} className="relative mb-[-87vh] h-[180vh] w-full">
      {/* 100svh: the visible viewport on phones, excluding the browser toolbar */}
      <div className="sticky top-0 h-screen h-[100svh] w-full overflow-hidden">
        <div className="page-gutter flex h-full items-start pt-28 side:items-center side:pt-16">
          <div className="w-full">
            {/* Text, over the dark left side of the desk scene */}
            <motion.div data-panel style={{ "--focus": card } as MotionStyle} className="max-w-[36rem] side:[.light_&]:w-fit side:[.light_&]:max-w-none">
              <motion.p style={role} className="text-[15px] text-ink-2">
                AI and machine learning engineer
              </motion.p>

              <h1 className="mt-3 whitespace-nowrap font-display text-[clamp(3.25rem,15vw,4.5rem)] font-normal leading-[0.95] tracking-[-0.02em] text-ink side:mt-4 side:text-[clamp(4.5rem,7.5vw,12rem)]">
                <span className="sr-only">{NAME}</span>
                <span aria-hidden className="inline-flex">
                  {NAME.split("").map((char, i) => (
                    <Letter key={i} char={char} index={i} t={t} s={s} />
                  ))}
                </span>
              </h1>

              <motion.p style={lede} className="mt-5 max-w-[34rem] text-[17px] leading-[1.6] text-ink-2 side:mt-6 side:text-[19px]">
                I build machine learning systems and the software around them, from fraud
                detection graphs and offline health assistants to plain-English cloud consoles.
              </motion.p>

              <motion.div style={actions} className="mt-7 flex flex-wrap items-center gap-2 side:mt-8">
                <a
                  href="#projects"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToStop("work");
                  }}
                  className="inline-flex h-11 items-center rounded-[10px] bg-ink px-5 text-[15px] font-medium text-canvas shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] transition-colors duration-200 hover:bg-ink/85"
                >
                  See selected work
                </a>
                <a
                  href="/Resume.pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-11 items-center rounded-[10px] px-4 text-[15px] text-ink-2 transition-colors duration-200 hover:bg-ink/[0.06] hover:text-ink"
                >
                  Resume
                </a>
              </motion.div>
            </motion.div>

          </div>
        </div>
      </div>
    </section>
  );
}
