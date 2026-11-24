import { StrictMode } from "react";
import { prerender } from "react-dom/static";
import App from "./App";

/**
 * Build-time prerender of the page (used by scripts/prerender.mjs), so the HTML ships with
 * every section's text, as the Next.js static export did. The 3D scene is client-only and
 * mounts after hydration.
 */
export async function render(): Promise<string> {
  const { prelude } = await prerender(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  return new Response(prelude).text();
}
