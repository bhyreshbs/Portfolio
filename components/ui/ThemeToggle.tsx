"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

const noSubscribe = () => () => {};

/**
 * Sun/moon icon button. The parent owns the theme change; this shows the right icon and
 * reports clicks. Renders a same-size placeholder until mounted (no hydration mismatch).
 */
export default function ThemeToggle({ onToggle }: { onToggle: () => void }) {
  const { resolvedTheme } = useTheme();
  // false on the server and the first client render, true after hydration
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);

  const isDark = resolvedTheme === "dark";
  const label = !mounted ? "Toggle theme" : isDark ? "Switch to light theme" : "Switch to dark theme";

  return (
    <button
      type="button"
      aria-label={label}
      onClick={onToggle}
      className="flex h-9 w-9 items-center justify-center rounded-[8px] text-ink-2 transition-colors duration-200 hover:bg-ink/[0.06] hover:text-ink"
    >
      {mounted && (isDark ? <Moon size={18} strokeWidth={1.75} /> : <Sun size={18} strokeWidth={1.75} />)}
    </button>
  );
}
