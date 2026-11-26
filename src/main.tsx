import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import App from "./App";
import { NotFound, RootBoundary } from "@/components/ui/StatusPages";

const root = document.getElementById("root")!;
// dist/404.html marks its root (scripts/prerender.mjs). The dev server answers every path with
// index.html, so there any path but "/" shows the 404 page too.
const notFound = root.dataset.page === "404" || (import.meta.env.DEV && !["/", "/index.html"].includes(window.location.pathname));
const app = (
  <StrictMode>
    <RootBoundary>{notFound ? <NotFound /> : <App />}</RootBoundary>
  </StrictMode>
);

// Production HTML is prerendered (scripts/prerender.mjs), so hydrate it; the dev server
// serves an empty root, so render from scratch there.
if (root.firstElementChild) hydrateRoot(root, app);
else createRoot(root).render(app);
