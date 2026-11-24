"use client";

import { useEffect } from "react";
import Lenis from "lenis";
import { useLowEnd } from "@/utils/lowEnd";
import { setLenis } from "@/utils/lenis";

export default function SmoothScrollProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const lowEnd = useLowEnd();

  useEffect(() => {
    // Low-end devices keep native scroll: lighter, no per-frame rAF overhead
    if (lowEnd) return;

    const lenis = new Lenis({
      // Proportional smoothing (each frame closes 10% of the gap to the target): follows the
      // wheel at once and settles quickly, at any frame rate. The fixed 1.2 s glide it replaces
      // stacked on top of the camera's own easing and left the desk trailing the wheel.
      lerp: 0.1,
      orientation: "vertical",
      gestureOrientation: "vertical",
      smoothWheel: true,
      wheelMultiplier: 1,
      touchMultiplier: 2,
    });

    // Shared through utils/lenis (not window.lenis: Lenis keeps its own metadata on that global)
    setLenis(lenis);
    let frame = 0;
    function raf(time: number) {
      lenis.raf(time);
      frame = requestAnimationFrame(raf);
    }

    frame = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(frame); // stop the loop, or it keeps driving a destroyed instance
      setLenis(null);
      lenis.destroy();
    };
  }, [lowEnd]);

  return <>{children}</>;
}
