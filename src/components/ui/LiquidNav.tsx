import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { setTheme, useScene } from "@/state/sceneStore";
import { cn } from "@/utils/cn";
import { useEntrance } from "@/utils/visited";
import { pathProgress, scrollToStop, type StopId } from "@/utils/scenePath";
import ThemeToggle from "@/components/ui/ThemeToggle";

const EASE = [0.16, 1, 0.3, 1] as const;

/*
 * The camera's shot list: each stop is a place on the desk, numbered in path order. The current
 * stop comes from the same camera path the 3D camera follows (utils/scenePath). New stops
 * (e.g. "Off the clock" at the PS5) are added here with their section.
 */
const STOPS: { id: StopId; label: string; object: string }[] = [
  { id: "desk", label: "Desk", object: "the whole desk" },
  { id: "about", label: "About", object: "the polaroid" },
  { id: "skills", label: "Skills", object: "the laptop terminal" },
  { id: "work", label: "Work", object: "the monitor" },
  { id: "feedback", label: "Feedback", object: "the tablet" },
  { id: "contact", label: "Contact", object: "contact details" },
];

const PLATE =
  "border-ink/10 bg-surface shadow-[inset_0_1px_0_rgb(var(--fg)/0.06),0_6px_18px_rgb(var(--shadow)/0.28)]";

/**
 * Always dark (.theme-dark), whatever the page theme. One floating plate, no bar: the logo, then the theme switch. The logo is a button; pressing it
 * slides the plate open to the right and lists the stops around the desk (the section navigation).
 */
export default function LiquidNav() {
  // enters 0.6 s after the reveal on a first visit (0.1 s on later ones)
  const { show, delay } = useEntrance(0.6, 0.1);
  const theme = useScene((s) => s.theme);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const items = useRef<(HTMLLIElement | null)[]>([]);
  // where the sliding marker sits: the current stop's box inside the list (null until measured)
  const [mark, setMark] = useState<{ left: number; width: number } | null>(null);

  // Camera progress picks the current stop
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      // continuous position along the camera path: 1.4 = 40% of the way from stop 1 to stop 2 (rounded to the nearest stop)
      const progress = pathProgress(window.scrollY);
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

  // Place the marker under the current stop; re-measure when the list reflows (resize, fonts)
  useLayoutEffect(() => {
    const place = () => {
      const el = items.current[active];
      if (el) setMark((m) => (m && m.left === el.offsetLeft && m.width === el.offsetWidth ? m : { left: el.offsetLeft, width: el.offsetWidth }));
    };
    place();
    const ro = new ResizeObserver(place);
    if (list.current) ro.observe(list.current);
    return () => ro.disconnect();
  }, [active]);

  // Stays open until the user presses somewhere outside the plate, or Escape
    useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onPress = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPress);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress);
    };
  }, [open]);

  return (
    <motion.header
      initial={{ y: -8, opacity: 0 }}
      animate={show ? { y: 0, opacity: 1 } : { y: -8, opacity: 0 }}
      transition={{ duration: 0.6, ease: EASE, delay }}
      // no full-width bar: two small plates float over the scene and leave the desk visible between them
      className="theme-dark pointer-events-none fixed inset-x-0 top-0 z-[100] pt-[max(0.75rem,env(safe-area-inset-top))]"
    >
      <div className="page-gutter flex items-start">
        {/* Plate: logo (opens the stops, which slide out to its right) and the theme switch */}
        <nav
          ref={root}
          aria-label="Scenes"
          className={cn(
            // solid, not blurred: a blur over the live 3D scene would be recomputed every frame
            "pointer-events-auto flex h-12 items-center rounded-[14px] border p-1.5 transition-[background-color,border-color,box-shadow] duration-300",
            PLATE
          )}
        >
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="scene-stops"
            aria-label={open ? "Close the section menu" : "Open the section menu"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-200 hover:bg-ink/[0.08]"
          >
            {/* white artwork, trimmed and centred in a square (logo-mark.png) */}
            <img
              src="/media/logo-mark.png"
              alt=""
              draggable={false}
              className="h-[26px] w-[26px] select-none object-contain"
            />
          </button>

          {/* Theme switch: a plain button beside the logo, always visible */}
          <ThemeToggle onToggle={() => setTheme(theme === "light" ? "dark" : "light")} />

          {/* Stops: zero width until opened, then the plate grows to the right */}
          <div
            id="scene-stops"
            inert={!open}
            className={cn(
              "grid transition-[grid-template-columns,margin] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
              open ? "ml-1.5 grid-cols-[1fr]" : "ml-0 grid-cols-[0fr]"
            )}
          >
            <div className="flex min-w-0 items-center overflow-hidden">
              <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-ink/10" />
              <ol ref={list} className="relative flex items-center gap-0.5 pl-1 pr-0.5">
                {/* One marker that slides between stops as the camera moves */}
                <span
                  aria-hidden
                  style={mark ? { left: mark.left, width: mark.width } : undefined}
                  className={cn(
                    "absolute top-0 h-9 rounded-[10px] bg-ink/[0.08] shadow-[inset_0_1px_0_rgb(var(--fg)/0.06)] transition-[left,width,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
                    mark ? "opacity-100" : "opacity-0"
                  )}
                >
                  <span className="absolute inset-x-3 bottom-[3px] h-px rounded-full bg-ink/70" />
                </span>
                {STOPS.map(({ id, label, object }, i) => {
                  const isActive = active === i;
                  return (
                    <li
                      key={id}
                      ref={(el) => {
                        items.current[i] = el;
                      }}
                      // each stop eases in a beat after the last as the plate opens
                      style={{ transitionDelay: open ? `${120 + i * 45}ms` : "0ms" }}
                      className={cn(
                        "relative shrink-0 transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
                        open ? "translate-x-0 opacity-100" : "-translate-x-3 opacity-0"
                      )}
                    >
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
                          "group flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13px] font-medium tracking-[-0.005em] transition-colors duration-200",
                          isActive ? "text-ink" : "text-ink-2 hover:bg-ink/[0.05] hover:text-ink"
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "font-mono text-[10px] tabular-nums transition-colors duration-200",
                            isActive ? "text-ink" : "text-ink-3 group-hover:text-ink-2"
                          )}
                        >
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <span className="hidden md:inline">{label}</span>
                      </a>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        </nav>
      </div>
    </motion.header>
  );
}
