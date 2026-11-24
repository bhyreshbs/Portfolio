import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import App from "./App";

const root = document.getElementById("root")!;
const app = (
  <StrictMode>
    <App />
  </StrictMode>
);

// Production HTML is prerendered (scripts/prerender.mjs), so hydrate it; the dev server
// serves an empty root, so render from scratch there.
if (root.firstElementChild) hydrateRoot(root, app);
else createRoot(root).render(app);
