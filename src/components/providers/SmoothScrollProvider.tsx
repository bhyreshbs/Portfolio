import { useEffect } from "react";
import { useLowEnd } from "@/utils/lowEnd";
import { setupScroll } from "@/scroll/setupScroll";

/**
 * Page scrolling: Lenis smoothing plus ScrollTrigger tracking (scroll/setupScroll).
 * Low-end devices (and reduced motion) keep native scroll: no smoothing loop.
 */
export default function SmoothScrollProvider({ children }: { children: React.ReactNode }) {
  const lowEnd = useLowEnd();
  useEffect(() => setupScroll(!lowEnd), [lowEnd]);
  return <>{children}</>;
}
