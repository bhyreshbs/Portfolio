import { cn } from "@/utils/cn";
import type { StopId } from "@/utils/scenePath";

/**
 * One camera stop on the page: the camera rests on this stop's object while its panel
 * sits beside it (side by side, from 768 px wide) or stacked over it (phones and upright tablets: the
 * heading above the object, the body on its own card below it, see utils/layout). A panel taller than
 * the screen simply scrolls past the object while the camera holds.
 *
 * `hold` adds a screen of scrolling while the camera rests, for an in-place moment on the
 * object (e.g. the polaroid turning over). The panel stays pinned meanwhile; stacked, the heading
 * sits at the top and the body at the bottom of the screen, the object between them. `stackHold`
 * (default: as `hold`) turns that off on stacked layouts for a body too tall to share the screen
 * with the object: there the section scrolls like any other.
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
  stackLede = true,
  aside,
  wide = false,
  hold = false,
  stackHold,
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
  /** Show the lede on stacked layouts (default), or leave room for the object */
  stackLede?: boolean;
  /** Small line under the lede, e.g. a hint about the moment on the object */
  aside?: React.ReactNode;
  /** Wider panel for list-heavy sections */
  wide?: boolean;
  hold?: boolean;
  /** Pin the section to one screen on stacked layouts (heading above, body below, the object between); default: as `hold` */
  stackHold?: boolean;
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
  // the body's own card where it sits over the 3D scene
  const bodySurface = "stack:-mx-3 stack:rounded-[16px] stack:border stack:border-ink/10 stack:bg-canvas/95 stack:p-3";
  // pinned on stacked layouts: the section is a full screen (or the whole hold) with the body at the bottom
  const pinned = stackHold ?? hold;

  return (
    <section
      id={id}
      data-stop={stop}
      data-steps={steps}
      aria-labelledby={`${id}-title`}
      className={cn(
        "relative z-10",
        hold && (pinned ? "h-[calc((var(--hold-screens)+1)*100svh)]" : "side:h-[calc((var(--hold-screens)+1)*100svh)]"),
        tuck && "side:-mt-[12svh]",
      )}
      style={hold ? ({ "--hold-screens": holdScreens } as React.CSSProperties) : undefined}
    >
      <div
        className={cn(
          "page-gutter flex items-start pt-28 side:items-center",
          hold ? "side:sticky side:top-0 side:h-[100svh] side:pt-0" : "side:min-h-[100svh] side:py-16",
          !hold && tail && "side:pb-[40svh]",
          pinned ? cn("stack:h-[100svh] stack:pb-5", hold && "stack:sticky stack:top-0") : "stack:min-h-[100svh] stack:pb-32"
        )}
      >
        <div
          data-panel
          className={cn("w-full", wide ? "max-w-[32rem]" : "max-w-[28rem]", pinned && "stack:flex stack:h-full stack:max-w-none stack:flex-col")}
        >
          <p className="font-mono text-xs text-ink-3">{label}</p>
          <h2 id={`${id}-title`} className="mt-3 font-display text-[clamp(3rem,6vw,5.5rem)] font-normal leading-[0.95] tracking-[-0.02em] text-ink short:mt-2 short:text-[2.75rem]">
            {title}
          </h2>
          <p className={cn("mt-4 text-[17px] leading-[1.6] text-ink-2 short:hidden", !stackLede && "stack:hidden")}>{lede}</p>
          {aside && <div className="mt-4 short:hidden">{aside}</div>}
          {children && (
            // Stacked: the object sits below the heading. A pinned stop puts the body at the bottom of the
            // screen (the object between), any other leaves the object a window and lets the body scroll up
            // over the scene on its own card.
            <div className={cn("mt-8 short:mt-4", bodySurface, pinned ? "stack:mt-auto" : "stack:mt-[48svh]")}>{children}</div>
          )}
        </div>
      </div>
    </section>
  );
}
