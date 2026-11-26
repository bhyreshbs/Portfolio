import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { LIGHT_THEME_READY, useScene } from "@/state/sceneStore";

const noSubscribe = () => () => {};

/**
 * Sun/moon icon button. The parent owns the theme change; this shows the right icon and
 * reports clicks. Renders a same-size placeholder until mounted (no hydration mismatch).
 */
export default function ThemeToggle({ onToggle }: { onToggle: () => void }) {
  const theme = useScene((s) => s.theme);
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
      title={!LIGHT_THEME_READY ? "Light theme, coming soon" : undefined}
      onClick={onToggle}
      className="flex h-9 w-9 items-center justify-center rounded-[10px] text-ink-2 transition-colors duration-200 hover:bg-ink/[0.06] hover:text-ink"
    >
      {mounted && (isDark ? <Moon size={18} strokeWidth={1.75} /> : <Sun size={18} strokeWidth={1.75} />)}
    </button>
  );
}
