import { useSyncExternalStore } from "react";

/*
 * Whether this session already saw the intro (the Preloader sets "hasVisited").
 * Read once per page load, so the flag being set partway through the first intro doesn't
 * change entrance delays that were already scheduled.
 */
let visitedAtLoad: boolean | undefined;

function getVisited() {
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

/** Seconds to wait before chrome (navbar, rail) enters: after the preloader on a first visit. */
export function useEntranceDelay(first = 2.4, repeat = 0.1) {
  return useSyncExternalStore(noSubscribe, getVisited, serverValue) ? repeat : first;
}
