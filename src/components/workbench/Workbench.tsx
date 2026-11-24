import { lazy, Suspense, useState, useSyncExternalStore } from "react";
import { usePerfTier } from "@/utils/lowEnd";
import { useScene } from "@/state/sceneStore";
import { isRepeatVisit } from "@/utils/visited";
import { cn } from "@/utils/cn";

// WebGL only exists in the browser: the scene (and three.js with it) loads in its own chunk,
// and only after mount, so the prerendered HTML never includes it
const WorkbenchScene = lazy(() => import("./Scene"));

const noSubscribe = () => () => {};

/**
 * The 3D desk, fixed behind the whole page. The camera travels between stops as you scroll
 * (see utils/scenePath and Scene's Rig); section panels sit beside each object. The scene
 * renders on demand, so the GPU idles whenever the camera is still.
 */
export default function Workbench() {
  const tier = usePerfTier();
  const theme = useScene((s) => s.theme);
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const ready = useScene((s) => s.ready);
  // Read once per load: the preloader sets this flag as it exits
  const [visited] = useState(isRepeatVisit);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 bg-canvas">
      {/* The scene fades in once it is ready (every shader compiled), instead of popping in */}
      <div className={cn("absolute inset-0 transition-opacity duration-500", ready ? "opacity-100" : "opacity-0")}>
        {mounted && (
          <Suspense fallback={null}>
            {/* intro delay: seconds after the reveal (it used to be 2.1 s after load, 0.3 s after the
                old fixed 1.8 s preloader ended) */}
            <WorkbenchScene tier={tier} light={theme === "light"} introDelay={visited ? 0 : 0.3} />
          </Suspense>
        )}
      </div>
      {/* Keeps panel text readable over the scene: left on wide screens, top on phones */}
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgb(var(--bg)/0.92)_0%,rgb(var(--bg)/0.82)_40%,rgb(var(--bg)/0.45)_50%,transparent_62%)] max-md:bg-[linear-gradient(180deg,rgb(var(--bg)/0.9)_0%,rgb(var(--bg)/0.6)_40%,transparent_60%)]" />
    </div>
  );
}
