import { cn } from "@/utils/cn";
import type { StopId } from "@/utils/scenePath";

/**
 * One camera stop on the page: the camera rests on this stop's object while its panel
 * sits beside it (left on desktop, above on phones, where the camera poses leave space).
 * The panel holds the whole section, so nothing covers the scene. A panel taller than the
 * screen simply scrolls past the object while the camera holds.
 *
 * `hold` adds a screen of scrolling while the camera rests, for an in-place moment on the
 * object (e.g. the polaroid turning over). The panel stays pinned meanwhile; on phones the
 * heading stays pinned over the object and the panel body follows after the moment.
 *
 * On side-by-side layouts the panel holds still and comes into and out of focus with the camera
 * (scroll/shotText), so the space between sections is never seen as empty page. `tail` gives a
 * long section room after its last line, so it is read before the camera sets off and the text
 * defocuses; `tuck` starts a section partly inside the empty lower part of the one before.
 */
export default function SceneStop({
  stop,
  id,
  label,
  title,
  lede,
  aside,
  wide = false,
  hold = false,
  holdScreens = 1,
  tail = false,
  tuck = false,
  steps,
  children,
}: {
  stop: StopId;
  /** HTML id for in-page links (#about, #projects…) */
  id: string;
  label: string;
  title: string;
  lede: string;
  /** Small line under the lede, e.g. a hint about the moment on the object */
  aside?: React.ReactNode;
  /** Wider panel for list-heavy sections */
  wide?: boolean;
  hold?: boolean;
  /** Screens of scrolling the hold lasts (side-by-side layouts), for a moment in several steps */
  holdScreens?: number;
  /** Room after the last line on side-by-side layouts, for a section taller than the screen */
  tail?: boolean;
  /** Start inside the previous section's empty lower part on side-by-side layouts */
  tuck?: boolean;
  /** The hold is a sequence of this many steps (scroll/autoSnap snaps step by step) */
  steps?: number;
  children?: React.ReactNode;
}) {
  const bodySurface = "max-md:-mx-3 max-md:rounded-[16px] max-md:border max-md:border-ink/10 max-md:bg-canvas/95 max-md:p-3";

  return (
    <section
      id={id}
      data-stop={stop}
      data-steps={steps}
      aria-labelledby={`${id}-title`}
      className={cn("relative z-10", hold && "md:h-[calc((var(--hold-screens)+1)*100svh)]", tuck && "md:-mt-[12svh]")}
      style={hold ? ({ "--hold-screens": holdScreens } as React.CSSProperties) : undefined}
    >
      <div
        className={cn(
          "page-gutter flex items-start pt-28 md:items-center",
          hold ? "sticky top-0 h-[100svh] md:pt-0" : cn("min-h-[100svh] pb-32 md:py-16", tail && "md:pb-[40svh]")
        )}
      >
        <div
          data-panel
          className={cn("w-full", wide ? "max-w-[32rem]" : "max-w-[28rem]")}
        >
          <p className="font-mono text-xs text-ink-3">{label}</p>
          <h2 id={`${id}-title`} className="mt-3 font-display text-[clamp(3rem,6vw,5.5rem)] font-normal leading-[0.95] tracking-[-0.02em] text-ink">
            {title}
          </h2>
          <p className="mt-4 text-[17px] leading-[1.6] text-ink-2">{lede}</p>
          {aside && <div className="mt-4">{aside}</div>}
          {children && (
            // Phones (layout under development, see SmallScreenGate): the object sits below the
            // heading, so leave it a window and let the body scroll up over the scene on its own
            // surface. Hold stops rendered their body a second time for phones; that copy is gone
            // until the phone layout is built, so every panel exists once.
            <div className={cn("mt-8", !hold && cn("max-md:mt-[48svh]", bodySurface))}>{children}</div>
          )}
        </div>
      </div>
    </section>
  );
}
