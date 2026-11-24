# Stack: Vite 8 + React 19 + react-three-fiber (not Next.js)

The site moved from Next.js to Vite on 2026-11-24 (fix.md Phase 1). Versions are newer than most training data:
Vite 8 (Rolldown), TypeScript 7, oxlint, Zustand 5, GSAP 3.15 with ScrollTrigger, three r187, R3F 9.8, drei 10.7.

- Before using a library API, check its installed types or docs under `node_modules/` and heed `@deprecated` tags
  (for example, Vite 8 deprecates `build.rollupOptions` in favour of `build.rolldownOptions`, and Rolldown deprecates
  `output.manualChunks` in favour of `output.codeSplitting`).
- Code lives in `src/`; `@/…` maps to `src/…`. Shared state is the Zustand store in `src/state/sceneStore.ts`;
  scroll is set up in `src/scroll/setupScroll.ts`.
- The page is prerendered at build time (`src/entry-server.tsx`, `scripts/prerender.mjs`) and hydrated on the
  client, so components must render the same on the server and on the first client render.
- Checks: `npm run lint`, `npx tsc -b`, `npm run build`, `npm run check:assets`.
