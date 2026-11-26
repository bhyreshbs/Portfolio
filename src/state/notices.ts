import { create } from "zustand";

/*
 * Site notices: small toasts in the corner (components/ui/Notices). Used for what visitors
 * should know but that doesn't deserve a page: parts still under development, the connection
 * dropping, a browser that can't show the 3D desk.
 *
 * Nothing is added during render, so the prerendered HTML never contains a notice and hydration
 * always matches.
 */

export type NoticeTone = "dev" | "error" | "info";

export interface Notice {
  id: string;
  tone: NoticeTone;
  /** Short mono label, e.g. "Under development" */
  label: string;
  text: string;
  action?: { label: string; run: () => void };
  /** Hide on its own after this many ms; persistent when left out */
  ttl?: number;
}

const MAX = 3;

export const useNotices = create<{ notices: Notice[] }>(() => ({ notices: [] }));

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Shows a notice, replacing one with the same id. */
export function notify(n: Notice) {
  useNotices.setState((s) => ({ notices: [...s.notices.filter((x) => x.id !== n.id), n].slice(-MAX) }));
  clearTimeout(timers.get(n.id));
  timers.delete(n.id);
  if (n.ttl) timers.set(n.id, setTimeout(() => dismiss(n.id), n.ttl));
}

export function dismiss(id: string) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  useNotices.setState((s) => ({ notices: s.notices.filter((x) => x.id !== id) }));
}

/** Shows a notice once per browser session (it isn't repeated on every page load). */
export function notifyOnce(n: Notice) {
  const key = `notice:${n.id}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    // storage blocked: show it; it may come back on the next load
  }
  notify(n);
}
