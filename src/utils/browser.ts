import { useSyncExternalStore } from "react";
import type { Browser } from "@/lib/content";

/*
 * The visitor's browser, for links that differ per browser (an extension's store page). Read
 * from the user agent; the brands that are built on Chromium are told apart by their own tokens
 * first (Edge "Edg/", Opera "OPR/", Brave's navigator.brave). The prerender knows no browser, so
 * the hook reports "other" there and on the first client render, then the real one.
 */

let cached: Browser | undefined;

export function detectBrowser(): Browser {
  if (cached) return cached;
  const ua = navigator.userAgent;
  const nav = navigator as Navigator & { brave?: unknown };
  if (/Edg(e|A|iOS)?\//.test(ua)) cached = "edge";
  else if (/OPR\/|Opera/.test(ua)) cached = "opera";
  else if (nav.brave) cached = "brave";
  else if (/Firefox\/|FxiOS/.test(ua)) cached = "firefox";
  else if (/Chrome\/|CriOS/.test(ua)) cached = "chrome";
  else if (/Safari\//.test(ua)) cached = "safari";
  else cached = "other";
  return cached;
}

const noSubscribe = () => () => {};

export function useBrowser(): Browser {
  return useSyncExternalStore(noSubscribe, detectBrowser, () => "other");
}
