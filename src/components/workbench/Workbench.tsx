import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { usePerfTier } from "@/utils/lowEnd";
import { useScene } from "@/state/sceneStore";
import { isRepeatVisit } from "@/utils/visited";
import { cn } from "@/utils/cn";
import { ErrorBoundary, isNetworkError } from "@/components/ui/StatusPages";

// WebGL only exists in the browser: the scene (and three.js with it) loads in its own chunk,
// and only after mount, so the prerendered HTML never includes it
const WorkbenchScene = lazy(() => import("./Scene"));

const noSubscribe = () => () => {};

let webgl: boolean | undefined;
/** Whether this browser can make a WebGL context at all (checked once). */
function hasWebGL() {
  if (webgl === undefined) {
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      webgl = !!gl;
      (gl as WebGLRenderingContext | null)?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      webgl = false;
    }
  }
  return webgl;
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
  const ready = useScene((s) => s.ready);
  const revealed = useScene((s) => s.revealed);
  // the build intro shows the scene from the moment the visitor enters, before the page is revealed
  const building = useScene((s) => s.build === "playing");
  // Read once per load: the preloader sets this flag as it exits
  const [visited] = useState(isRepeatVisit);
  const sceneError = useScene((s) => s.sceneError);
  const canDraw = mounted && hasWebGL();

  useEffect(() => {
    if (mounted && !hasWebGL()) useScene.getState().set({ sceneError: "webgl" });
  }, [mounted]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 bg-canvas">
      {/* The scene fades in once it is ready (every shader compiled) and the page is revealed, slowly
          and with the camera settling at the same time (Scene's Rig), instead of popping in */}
      <div
        className={cn(
          "absolute inset-0 transition-opacity duration-[1400ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
          ready && (revealed || building) ? "opacity-100" : "opacity-0",
        )}
      >
        {canDraw && !sceneError && (
          // A chunk or model that fails to download, or a scene that throws, ends here instead of
          // taking the page down: a network failure gets the network error page, anything else a notice
          <ErrorBoundary
            fallback={() => null}
            onError={(error) => useScene.getState().set({ sceneError: isNetworkError(error) ? "network" : "scene" })}
          >
            <Suspense fallback={null}>
              {/* intro delay: seconds after the reveal (it used to be 2.1 s after load, 0.3 s after the
                  old fixed 1.8 s preloader ended) */}
              <WorkbenchScene tier={tier} light={theme === "light"} introDelay={visited ? 0 : 0.3} />
            </Suspense>
          </ErrorBoundary>
        )}
      </div>
      {/* Keeps panel text readable over the scene: left on wide screens, top on phones */}
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgb(var(--bg)/0.8)_0%,rgb(var(--bg)/0.55)_28%,rgb(var(--bg)/0.16)_40%,transparent_48%)] stack:bg-[linear-gradient(180deg,rgb(var(--bg)/0.94)_0%,rgb(var(--bg)/0.82)_30%,rgb(var(--bg)/0.45)_50%,transparent_68%)] stack:[.light_&]:bg-[linear-gradient(180deg,rgb(var(--bg)/0.93)_0%,rgb(var(--bg)/0.84)_27%,rgb(var(--bg)/0.4)_39%,transparent_49%)]" />
      {/* Daylight: pale walls give grey text less to stand on, so the reading fade is firmer (light theme only) */}
      <div className="absolute inset-0 hidden [.light_&]:block stack:[.light_&]:hidden bg-[linear-gradient(90deg,rgb(var(--bg)/0.6)_0%,rgb(var(--bg)/0.5)_30%,rgb(var(--bg)/0.2)_44%,transparent_54%)]" />
    </div>
  );
}
