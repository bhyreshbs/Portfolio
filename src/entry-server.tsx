import { StrictMode } from "react";
import { prerender } from "react-dom/static";
import App from "./App";
import { NotFound, RootBoundary } from "@/components/ui/StatusPages";

/**
 * Build-time prerender of the page (used by scripts/prerender.mjs), so the HTML ships with
 * every section's text, as the Next.js static export did. The 3D scene is client-only and
 * mounts after hydration.
 */
export async function render(): Promise<string> {
  const { prelude } = await prerender(
    <StrictMode>
      <RootBoundary>
        <App />
      </RootBoundary>
    </StrictMode>,
  );
  return new Response(prelude).text();
}

/** The 404 page, for dist/404.html. */
export async function render404(): Promise<string> {
  const { prelude } = await prerender(
    <StrictMode>
      <RootBoundary>
        <NotFound />
      </RootBoundary>
    </StrictMode>,
  );
  return new Response(prelude).text();
}
