"use client";

import { motion } from "framer-motion";
import { cn } from "@/utils/cn";
import type { StopId } from "@/utils/scenePath";

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * One camera stop on the page: the camera rests on this stop's object while its panel
 * sits beside it (left on desktop, above on phones, where the camera poses leave space).
 * The panel holds the whole section, so nothing covers the scene. A panel taller than the
 * screen simply scrolls past the object while the camera holds.
 *
 * `hold` adds a screen of scrolling while the camera rests, for an in-place moment on the
 * object (e.g. the polaroid turning over). The panel stays pinned meanwhile; on phones the
 * heading stays pinned over the object and the panel body follows after the moment.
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
  children?: React.ReactNode;
}) {
  const bodySurface = "max-md:-mx-3 max-md:rounded-[16px] max-md:border max-md:border-ink/10 max-md:bg-canvas/95 max-md:p-3";

  return (
    <section id={id} data-stop={stop} aria-labelledby={`${id}-title`} className={cn("relative z-10", hold && "md:h-[200svh]")}>
      <div
        className={cn(
          "page-gutter flex items-start pt-28 md:items-center",
          hold ? "sticky top-0 h-[100svh] md:pt-0" : "min-h-[100svh] pb-32 md:py-16"
        )}
      >
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.7, ease: EASE }}
          className={cn("w-full", wide ? "max-w-[32rem]" : "max-w-[28rem]")}
        >
          <p className="font-mono text-xs text-ink-3">{label}</p>
          <h2 id={`${id}-title`} className="mt-3 font-display text-[clamp(3rem,6vw,5.5rem)] font-normal leading-[0.95] tracking-[-0.02em] text-ink">
            {title}
          </h2>
          <p className="mt-4 text-[17px] leading-[1.6] text-ink-2">{lede}</p>
          {aside && <div className="mt-4">{aside}</div>}
          {children && (
            // Phones: the object sits below the heading, so leave it a window and let the body
            // scroll up over the scene on its own quiet surface
            <div className={cn("mt-8", hold ? "max-md:hidden" : cn("max-md:mt-[48svh]", bodySurface))}>{children}</div>
          )}
        </motion.div>
      </div>

      {/* Phones, hold stops: the body follows the moment instead of covering it */}
      {hold && children && (
        <div className="relative px-6 pb-32 pt-[95svh] md:hidden">
          <div className={bodySurface}>{children}</div>
        </div>
      )}
    </section>
  );
}
