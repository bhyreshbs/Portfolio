import { lazy, Suspense, useState, useSyncExternalStore } from "react";
import { usePerfTier } from "@/utils/lowEnd";
import { useScene } from "@/state/sceneStore";

// WebGL only exists in the browser: the scene (and three.js with it) loads in its own chunk,
// and only after mount, so the prerendered HTML never includes it
const WorkbenchScene = lazy(() => import("./Scene"));

const noSubscribe = () => () => {};
function readVisited() {
  try {
    return !!sessionStorage.getItem("hasVisited");
  } catch {
    return false;
  }
}

/**
 * The 3D desk, fixed behind the whole page. The camera travels between stops as you scroll
 * (see utils/scenePath and Scene's Rig); section panels sit beside each object. The scene
 * renders on demand, so the GPU idles whenever the camera is still.
 */
export default function Workbench() {
  const tier = usePerfTier();
  const theme = useScene((s) => s.theme);
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  // Read once: the preloader sets this flag partway through the first intro
  const [visited] = useState(readVisited);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 bg-canvas">
      {mounted && (
        <Suspense fallback={null}>
          <WorkbenchScene tier={tier} light={theme === "light"} introDelay={visited ? 0 : 2.1} />
        </Suspense>
      )}
      {/* Keeps panel text readable over the scene: left on wide screens, top on phones */}
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgb(var(--bg)/0.92)_0%,rgb(var(--bg)/0.82)_40%,rgb(var(--bg)/0.45)_50%,transparent_62%)] max-md:bg-[linear-gradient(180deg,rgb(var(--bg)/0.9)_0%,rgb(var(--bg)/0.6)_40%,transparent_60%)]" />
    </div>
  );
}
