import { useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import { setTheme, useScene } from "@/state/sceneStore";
import { cn } from "@/utils/cn";
import { useEntrance } from "@/utils/visited";
import { scrollToStop, type StopId } from "@/utils/scenePath";
import ThemeToggle from "@/components/ui/ThemeToggle";
import SecureImage from "@/components/ui/secure-image/SecureImage";

const NAME = "Bhyresh BS";
const EASE = [0.16, 1, 0.3, 1] as const;

// Scroll position as an external store: components re-render only when a derived flag flips.
// The server snapshot is "top of the page", which matches the first client render.
function subscribeScroll(onChange: () => void) {
  window.addEventListener("scroll", onChange, { passive: true });
  window.addEventListener("resize", onChange);
  return () => {
    window.removeEventListener("scroll", onChange);
    window.removeEventListener("resize", onChange);
  };
}
const atTop = () => false;

/**
 * Top bar: identity on the left, theme and Contact on the right. Section navigation lives in
 * the SceneRail at the bottom of the screen, as the camera's stops around the desk.
 *
 * The brand tile is a "B" mark while the hero is on screen and swaps to the profile photo,
 * then the name, as the hero hands them over on scroll.
 */
export default function LiquidNav() {
  // enters 0.6 s after the reveal on a first visit (0.1 s on later ones)
  const { show, delay } = useEntrance(0.6, 0.1);
  // Thresholds follow the hero's 80vh pin: the text has left by ~0.1 of a screen, the name by ~0.5
  const pastHero = useSyncExternalStore(subscribeScroll, () => window.scrollY > window.innerHeight * 0.1, atTop);
  const nameIn = useSyncExternalStore(subscribeScroll, () => window.scrollY > window.innerHeight * 0.48, atTop);
  const theme = useScene((s) => s.theme);

  const go = (e: React.MouseEvent, id: StopId) => {
    e.preventDefault();
    scrollToStop(id);
  };

  return (
    <motion.header
      initial={{ y: -8, opacity: 0 }}
      animate={show ? { y: 0, opacity: 1 } : { y: -8, opacity: 0 }}
      transition={{ duration: 0.6, ease: EASE, delay }}
      className="fixed inset-x-0 top-0 z-[100] pt-[env(safe-area-inset-top)]"
    >
      {/* Bar surface: appears once the page scrolls */}
      <div
        aria-hidden
        className={cn(
          // solid, not blurred: a blur over the live 3D scene would be recomputed every frame
          "absolute inset-0 border-b transition-[background-color,border-color,opacity] duration-300",
          pastHero ? "border-ink/10 bg-canvas/95 opacity-100" : "border-transparent bg-canvas/0 opacity-0"
        )}
      />

      <div className="page-gutter relative flex h-16 items-center justify-between gap-4">
        {/* Brand */}
        <a
          href="#hero"
          onClick={(e) => go(e, "desk")}
          aria-label={`${NAME}, back to the desk`}
          className="-ml-1 flex items-center gap-3 rounded-[10px] p-1"
        >
          <span className="relative h-8 w-8 shrink-0">
            <motion.span
              animate={{ opacity: pastHero ? 0 : 1, scale: pastHero ? 0.9 : 1 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="absolute inset-0 flex items-center justify-center rounded-[8px] bg-ink pt-0.5 font-display text-xl leading-none text-canvas"
            >
              B
            </motion.span>
            <motion.span
              animate={{ opacity: pastHero ? 1 : 0, scale: pastHero ? 1 : 0.9 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="absolute inset-0 overflow-hidden rounded-[8px] bg-raised"
            >
              <SecureImage src="/media/profile.webp" alt="" className="h-full w-full origin-[58%_44%] scale-[2.6] object-cover" />
              <span className="absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-ink/10" />
            </motion.span>
          </span>

          {/* Name: appears once the hero's name has left */}
          <span aria-hidden className="flex whitespace-pre text-[15px] font-medium text-ink">
            {NAME.split("").map((ch, i) => (
              <motion.span
                key={i}
                initial={false}
                animate={nameIn ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
                transition={
                  nameIn
                    ? { duration: 0.35, ease: EASE, delay: i * 0.025 }
                    : { duration: 0.15, delay: (NAME.length - 1 - i) * 0.01 }
                }
                className="inline-block"
              >
                {ch}
              </motion.span>
            ))}
          </span>
        </a>

        <div className="flex items-center gap-2">
          <ThemeToggle onToggle={() => setTheme(theme === "light" ? "dark" : "light")} />
          <a
            href="#contact"
            onClick={(e) => go(e, "contact")}
            className="inline-flex h-9 items-center rounded-[8px] bg-ink px-4 text-sm font-medium text-canvas shadow-[inset_0_1px_0_rgb(255_255_255/0.12)] transition-colors duration-200 hover:bg-ink/85"
          >
            Contact
          </a>
        </div>
      </div>
    </motion.header>
  );
}
