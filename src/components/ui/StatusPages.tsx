import { Component, useSyncExternalStore, type ErrorInfo, type ReactNode } from "react";
import StatusPage from "@/components/ui/StatusPage";
import { useScene } from "@/state/sceneStore";
import { CONTACT } from "@/lib/content";

/*
 * The site's status pages, all on StatusPage:
 *   NotFound      404, prerendered to dist/404.html (scripts/prerender.mjs), which Vercel serves
 *                 for any path that doesn't exist
 *   NetworkError  over the page when the 3D desk couldn't be downloaded (Workbench)
 *   CrashPage     when the page itself hits an error it can't recover from (RootBoundary)
 *   SmallScreenGate  over the site on phones and upright tablets, whose layouts are under
 *                 development (shown and hidden by CSS, `.small-screen-gate` in globals.css)
 */

const noSubscribe = () => () => {};

export function NotFound() {
  // the prerender has no window: the path is filled in on the client, after hydration (reading it
  // during the first render would make the hydrated text differ from the prerendered HTML)
  const path = useSyncExternalStore(noSubscribe, () => window.location.pathname, () => "/");
  return (
    <StatusPage
      label="404"
      title="Nothing on this desk"
      text="This page doesn't exist. The link may be old, or the address has a typo."
      command={`cd ${path}`}
      output="cd: no such file or directory"
      primary={{ label: "Back to the desk", href: "/" }}
      secondary={{ label: "Contact", href: "/#contact" }}
    />
  );
}

export function NetworkError({ onContinue }: { onContinue: () => void }) {
  return (
    <StatusPage
      overlay
      label="Network error"
      title="The desk didn't load"
      text="The 3D desk is downloaded as you arrive, and the connection dropped before it finished. Check your network and try again, or read the site without it."
      command="load ./models/desk.glb"
      output="error: could not reach the server"
      primary={{ label: "Try again", onClick: () => window.location.reload() }}
      secondary={{ label: "Continue without the 3D desk", onClick: onContinue }}
    />
  );
}

export function CrashPage({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error);
  return (
    <StatusPage
      label="Error"
      title="Something went wrong"
      text="The page hit an error it couldn't recover from. Reloading usually fixes it; if it keeps happening, I'd like to know."
      command="render ./portfolio"
      output={`error: ${message.slice(0, 160) || "unknown error"}`}
      primary={{ label: "Reload", onClick: () => window.location.reload() }}
      secondary={{ label: "Email me", href: CONTACT.find((c) => c.id === "email")?.href ?? "/#contact" }}
    />
  );
}

export function SmallScreenGate() {
  const email = CONTACT.find((c) => c.id === "email")?.href ?? "/#contact";
  const linkedin = CONTACT.find((c) => c.id === "linkedin")?.href ?? "/#contact";
  return (
    <div className="small-screen-gate fixed inset-0 z-[300] overflow-y-auto">
      <StatusPage
        label="Coming soon"
        headingLevel={2}
        title="Made for bigger screens, for now"
        text="The phone and portrait layouts are under development. Open the site on a laptop or desktop, or turn your tablet sideways."
        command="open ./portfolio --screen small"
        output="not supported yet: coming soon"
        primary={{ label: "Email me", href: email }}
        secondary={{ label: "LinkedIn", href: linkedin }}
      />
    </div>
  );
}

/** Catches errors below it and renders `fallback` instead; `onError` hears about them first. */
export class ErrorBoundary extends Component<
  { children: ReactNode; fallback: (error: unknown) => ReactNode; onError?: (error: unknown) => void },
  { error: unknown; failed: boolean }
> {
  state = { error: null as unknown, failed: false };

  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    this.props.onError?.(error);
    if (import.meta.env.DEV) console.error(error, info.componentStack);
  }

  render() {
    return this.state.failed ? this.props.fallback(this.state.error) : this.props.children;
  }
}

/** The whole page: a crash shows CrashPage instead of a blank screen. */
export function RootBoundary({ children }: { children: ReactNode }) {
  return <ErrorBoundary fallback={(error) => <CrashPage error={error} />}>{children}</ErrorBoundary>;
}

/** Whether a failure looks like the network (a chunk or a model that didn't download). */
export function isNetworkError(error: unknown) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /fetch|network|dynamically imported module|load(ing)? (chunk|module)|could not load|failed to load|404|ERR_/i.test(text);
}

/** The network error page over the site, until the visitor chooses to carry on without the desk. */
export function SceneNetworkError() {
  const sceneError = useScene((s) => s.sceneError);
  const dismissed = useScene((s) => s.sceneErrorDismissed);
  if (sceneError !== "network" || dismissed) return null;
  return <NetworkError onContinue={() => useScene.getState().set({ sceneErrorDismissed: true })} />;
}
