import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Image as Polaroid, LampDesk, Mail, Monitor, PenLine, SquareTerminal, type LucideIcon } from "lucide-react";
import { cn } from "@/utils/cn";
import { useEntrance } from "@/utils/visited";
import { pathProgress, scrollToStop, type StopId } from "@/utils/scenePath";
import { useScene } from "@/state/sceneStore";

/*
 * Scene rail: the site's section navigation, drawn as the camera's shot list.
 * Each stop is a place on the desk. Progress comes from the same camera path the 3D camera
 * follows (utils/scenePath), so the amber fill shows exactly where the camera is between
 * stops. New stops (e.g. "Off the clock" at the PS5) are added here with their section.
 */
const STOPS: { id: StopId; label: string; object: string; Icon: LucideIcon }[] = [
  { id: "desk", label: "Desk", object: "the whole desk", Icon: LampDesk },
  { id: "about", label: "About", object: "the polaroid", Icon: Polaroid },
  { id: "skills", label: "Skills", object: "the laptop terminal", Icon: SquareTerminal },
  { id: "work", label: "Work", object: "the monitor", Icon: Monitor },
  { id: "feedback", label: "Feedback", object: "the tablet", Icon: PenLine },
  { id: "contact", label: "Contact", object: "contact details", Icon: Mail },
];
const EASE = [0.16, 1, 0.3, 1] as const;

export default function SceneRail() {
  // enters 0.8 s after the reveal on a first visit (0.2 s on later ones)
  const { show, delay } = useEntrance(0.8, 0.2);
  const [active, setActive] = useState(0);
  const fills = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      // continuous position along the camera path: 1.4 = 40% of the way from stop 1 to stop 2
      const progress = pathProgress(window.scrollY);
      fills.current.forEach((el, i) => {
        if (el) el.style.transform = `scaleX(${Math.min(1, Math.max(0, progress - i))})`;
      });
      setActive(Math.min(STOPS.length - 1, Math.floor(progress + 0.5)));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // re-measured stops (layout changed) move the anchors
    const off = useScene.subscribe((s, prev) => {
      if (s.anchors !== prev.anchors) schedule();
    });
    return () => {
      off();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <motion.nav
      aria-label="Scenes"
      initial={{ opacity: 0, y: 12 }}
      animate={show ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
      transition={{ duration: 0.6, ease: EASE, delay }}
      className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-4 z-[90] sm:left-1/2 sm:-translate-x-1/2"
    >
      <ol className="flex items-center rounded-[14px] border border-ink/10 bg-canvas/95 p-1.5 shadow-[0_8px_24px_rgb(var(--shadow)/0.25)]">
        {STOPS.map(({ id, label, object, Icon }, i) => {
          const isActive = active === i;
          return (
            <li key={id} className="flex items-center">
              {i > 0 && (
                // track segment between two stops; the amber fill shows the camera's progress
                <span aria-hidden className="relative mx-0.5 h-px w-3 overflow-hidden bg-ink/15 sm:mx-1 sm:w-6">
                  <span
                    ref={(el) => {
                      fills.current[i - 1] = el;
                    }}
                    className="absolute inset-0 origin-left scale-x-0 bg-accent"
                  />
                </span>
              )}
              <a
                href={`#${id}`}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToStop(id);
                }}
                aria-current={isActive ? "step" : undefined}
                aria-label={`${label}: ${object}`}
                title={`${label}: ${object}`}
                className={cn(
                  "relative flex h-9 items-center gap-2 rounded-[9px] px-2.5 text-[13px] transition-colors duration-200",
                  isActive ? "text-ink" : "text-ink-2 hover:text-ink"
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="rail-active"
                    transition={{ duration: 0.35, ease: EASE }}
                    className="absolute inset-0 -z-10 rounded-[9px] bg-ink/[0.08]"
                  />
                )}
                <Icon
                  aria-hidden
                  size={16}
                  strokeWidth={1.75}
                  className={cn("shrink-0 transition-colors duration-200", isActive ? "text-accent" : "text-ink-3")}
                />
                <span className="hidden sm:inline">{label}</span>
              </a>
            </li>
          );
        })}
      </ol>
    </motion.nav>
  );
}
