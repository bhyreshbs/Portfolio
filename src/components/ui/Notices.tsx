import { useEffect, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { dismiss, notify, notifyOnce, useNotices, type NoticeTone } from "@/state/notices";
import { useScene } from "@/state/sceneStore";
import { cn } from "@/utils/cn";

const EASE = [0.16, 1, 0.3, 1] as const;
const noSubscribe = () => () => {};

// A small dot before the label says what kind of notice it is; the text carries the rest
const DOT: Record<NoticeTone, string> = {
  dev: "bg-ink-2",
  error: "bg-[#e5534b]",
  info: "bg-ink-3",
};

/**
 * Toasts in the bottom-right corner, always dark like the navbar (`theme-dark`), and the site's
 * standing notices: the site being under development, the connection dropping and coming back,
 * and a browser without WebGL. (Unfinished features don't run at all: see SmallScreenGate and
 * setTheme.)
 */
export default function Notices() {
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const notices = useNotices((s) => s.notices);
  useSiteNotices();
  if (!mounted) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="theme-dark pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-[110] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
    >
      <AnimatePresence initial={false}>
        {notices.map((n) => (
          <motion.div
            key={n.id}
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4, transition: { duration: 0.18 } }}
            transition={{ duration: 0.35, ease: EASE }}
            className="pointer-events-auto rounded-[14px] border border-ink/10 bg-surface p-4 pr-3 text-ink shadow-[inset_0_1px_0_rgb(var(--fg)/0.06),0_8px_24px_rgb(var(--shadow)/0.35)]"
          >
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-mono text-[11px] text-ink-3">
                  <span aria-hidden className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT[n.tone])} />
                  {n.label}
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{n.text}</p>
                {n.action && (
                  <button
                    type="button"
                    onClick={() => {
                      n.action?.run();
                      dismiss(n.id);
                    }}
                    className="mt-2 rounded-[6px] text-[13px] font-medium text-ink underline decoration-ink/25 underline-offset-4 transition-colors duration-200 hover:decoration-ink/70"
                  >
                    {n.action.label}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(n.id)}
                aria-label="Dismiss"
                className="-mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-ink-3 transition-colors duration-200 hover:bg-ink/[0.06] hover:text-ink"
              >
                <X size={15} strokeWidth={1.75} />
              </button>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** The notices the site raises by itself. */
function useSiteNotices() {
  const revealed = useScene((s) => s.revealed);
  const sceneError = useScene((s) => s.sceneError);

  // The site as a whole: once, a moment after the page is revealed
  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(
      () =>
        notifyOnce({
          id: "under-development",
          tone: "dev",
          label: "Under development",
          text: "This site is still being built. Some parts are unfinished and will keep changing.",
        }),
      1800,
    );
    return () => clearTimeout(t);
  }, [revealed]);

  // The connection: a standing notice while offline, a short one when it's back
  useEffect(() => {
    const offline = () =>
      notify({
        id: "network",
        tone: "error",
        label: "Offline",
        text: "You're offline. What's on screen keeps working; sending feedback and anything not loaded yet will wait for the connection.",
      });
    const online = () => notify({ id: "network", tone: "info", label: "Back online", text: "The connection is back.", ttl: 3500 });
    if (!navigator.onLine) offline();
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, []);

  // No WebGL, or the scene failed for a reason other than the network (that one gets a page)
  useEffect(() => {
    if (sceneError === "webgl")
      notify({
        id: "scene",
        tone: "info",
        label: "3D desk unavailable",
        text: "This browser can't show the 3D desk (WebGL is off or unsupported). Everything else on the site works.",
      });
    if (sceneError === "scene")
      notify({
        id: "scene",
        tone: "error",
        label: "3D desk unavailable",
        text: "The 3D desk couldn't start on this device. Everything else on the site works.",
        action: { label: "Reload", run: () => window.location.reload() },
      });
  }, [sceneError]);
}
