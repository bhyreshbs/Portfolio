import { useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Moon, Sun } from "lucide-react";
import { LIGHT_THEME_READY, themeHooks, useScene } from "@/state/sceneStore";

const noSubscribe = () => () => {};
const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * Sun/moon icon button. The parent owns the theme change; this shows the right icon and
 * reports clicks. Renders a same-size placeholder until mounted (no hydration mismatch).
 * On a change the icon turns over at once (the sun comes up from below, the moon swings in from
 * the side) while the room follows (themeSweep.tsx); clicks wait until the room has changed.
 */
export default function ThemeToggle({ onToggle }: { onToggle: () => void }) {
  // the theme being shown or on its way
  const theme = useScene((s) => s.themeSweep?.to ?? s.theme);
  const busy = useScene((s) => s.themeSweep !== null);
  // false on the server and the first client render, true after hydration
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);

  const isDark = theme === "dark";
  const label = !LIGHT_THEME_READY
    ? "Light theme, coming soon"
    : !mounted
      ? "Toggle theme"
      : isDark
        ? "Switch to light theme"
        : "Switch to dark theme";

  return (
    <button
      type="button"
      aria-label={label}
      aria-busy={busy || undefined}
      title={!LIGHT_THEME_READY ? "Light theme, coming soon" : undefined}
      onClick={busy ? undefined : onToggle}
      onPointerEnter={() => themeHooks.preload?.()}
      onFocus={() => themeHooks.preload?.()}
      className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-[10px] text-ink-2 transition-colors duration-200 hover:bg-ink/[0.06] hover:text-ink"
    >
      {mounted && (
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={theme}
            className="flex"
            initial={isDark ? { opacity: 0, rotate: -70, x: -10, scale: 0.6 } : { opacity: 0, rotate: 90, y: 14, scale: 0.6 }}
            animate={{ opacity: 1, rotate: 0, x: 0, y: 0, scale: 1 }}
            exit={isDark ? { opacity: 0, rotate: -90, y: 14, scale: 0.6 } : { opacity: 0, rotate: 70, x: 10, scale: 0.6 }}
            transition={{ duration: 0.55, ease: EASE }}
          >
            {isDark ? <Moon size={18} strokeWidth={1.75} /> : <Sun size={18} strokeWidth={1.75} />}
          </motion.span>
        </AnimatePresence>
      )}
    </button>
  );
}
