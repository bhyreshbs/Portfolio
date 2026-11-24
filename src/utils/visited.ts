import { useSyncExternalStore } from "react";
import { useScene } from "@/state/sceneStore";

/*
 * Whether this session already saw the intro (the Preloader sets "hasVisited" when it exits).
 * Read once per page load, so the flag being set partway through the first intro doesn't
 * change entrance timings that were already scheduled.
 */
let visitedAtLoad: boolean | undefined;

export function isRepeatVisit() {
  if (visitedAtLoad === undefined) {
    try {
      visitedAtLoad = !!sessionStorage.getItem("hasVisited");
    } catch {
      visitedAtLoad = false; // storage blocked
    }
  }
  return visitedAtLoad;
}
const noSubscribe = () => () => {};
const serverValue = () => false;

/**
 * When page chrome (navbar, rail, hero text) enters: `show` turns true once the page is revealed
 * (the preloader has gone, see Preloader), and `delay` staggers it after that: `first` seconds
 * on the first visit of the session, `repeat` on later ones (no preloader then).
 */
export function useEntrance(first: number, repeat: number) {
  const repeatVisit = useSyncExternalStore(noSubscribe, isRepeatVisit, serverValue);
  const show = useScene((s) => s.revealed);
  return { show, delay: repeatVisit ? repeat : first };
}
