# Changelog: workbench v2 (fix.md)

Branch `workbench-v2`. Rollback point: tag `legacy-workbench` (commit 6a41dc4). Phases run in the agreed order: 0 → 2 → 3 pilot → 1 → the rest.

## Housekeeping before Phase 0 (2026-11-24)

- Committed the uncommitted 3D workbench (W1–W7) as 6a41dc4 and tagged it `legacy-workbench`. Without this the tag would have pointed at the pre-3D site.
- **Every `.blend` was inside `public/` and was being deployed publicly.** Moved them to `assets-src/blender/<object>/` (committed, ~7.8 MB) together with `polaroid/photo.png`, which the polaroid `.blend` uses.
- Unused 4K/3200 px hero renders (~39 MB) moved from `public/` to `assets-src/renders/` (git-ignored). Root `Keyboard.blend*` and render PNGs (duplicates) moved to `assets-src/_root/` (git-ignored).
- `.gitignore`: `scratch/`, `assets-src/renders/`, `assets-src/_root/`, `*.blend1`, `finish-setup.ps1`.

## Phase 0: Baseline and guardrails (2026-11-24)

**Changed**
- `components/workbench/Scene.tsx` (`onCreated`): the renderer is exposed as `window.__gl` in dev, or in production with `?perf`. Verified on a production build: absent without the flag, present with it.
- `perf-budget.json`: the section 1 acceptance numbers.
- `scripts/check-assets.mjs` + `npm run check:assets`: reads every GLB under `public/models/v2` (or a folder passed after `--`) with `@gltf-transform/core` and fails on a GLB > 3 MB, a texture > 2048 px, scene totals over 300k triangles / 12 meshes / 6 materials, or any PBR-only material extension. New devDependencies: `@gltf-transform/core`, `@gltf-transform/extensions`, `draco3dgltf`.
  - `npm run check:assets` → passes (no v2 assets yet).
  - `npm run check:assets -- public` → fails as expected with 18 violations (15 PBR materials; 374,500 triangles; 727 meshes; 120 materials).
- `audit/baseline.json`, `audit/stills/before/` (one still per camera stop, both GPUs), and `audit/harness/` (the Playwright measurement, scene census and static server used, so Phase 8 can repeat the method exactly; run from a folder that has `playwright-core`).

**Baseline: production build** (`next build`, `output: "export"`, served statically). Viewport 1536×864 CSS at devicePixelRatio 1.25, headed browser.

| | Chrome → RTX 3050 | Playwright Chromium → Iris Xe |
|---|---|---|
| Perf tier picked | full (high) | **mid** |
| Pixel ratio / buffer | 1.5 → 2281×1296 | 1.5 → 2281×1296 |
| Load to scene ready | 3.7 s | 3.5 s |
| One frame (all passes) | 390 calls, 1,122,879 triangles | 390 calls, 1,122,879 triangles |
| Scroll avg FPS | 59.6 | 57.5 |
| p50 / p95 / p99 | 16.7 / 16.9 / 17.0 ms | 16.7 / 17.2 / 33.4 ms |
| Frames > 33 ms (worst) | 1 (66.5 ms) | 5 (49.8 ms) |
| GPU ms per frame, as shipped | **3.00** | **7.69** |
| at pixel ratio 1 | 1.80 | 5.58 |
| without shadow-map redraw | 2.05 | 6.09 |
| with transmission off | 2.48 | 7.29 |
| Scene | 133 meshes, 374,796 tris, 6 lights, 1 shadow light (2048²), 125 casters, 110 Standard + 14 Physical + 3 Basic | same |
| Console errors / warnings | 0 | 0 |

**Differences from the earlier dev-mode audit (DIAGNOSTIC_REPORT.md).** Those numbers were pessimistic, as fix.md rule 6 warned:
- GPU time on the RTX is **3.0 ms**, not 8.4 ms. Iris Xe is **7.7 ms**, not 10.9 ms. The method was the same, so the dev-mode numbers were probably taken in a lower power state. The roadmap already noted that Windows Energy Saver capped pages to 30 fps. Measure plugged in, on Best performance.
- The Iris Xe was **not** demoted to `lite` this time; it stayed on `mid`. The false demotion seen in dev came from slow dev-mode loading tripping the frame monitor. The Phase 2.2 fix still applies (a slow network can do the same), but it matters less.
- So the RTX already meets the ≤ 3 ms target. The Iris Xe (7.7 ms vs ≤ 6 ms), draw calls (390 vs ≤ 30), triangles (1.12 M vs ≤ 300k), lights and shadows remain the real gaps, plus the moiré visible in `audit/stills/before/chromium-irisxe-3-work.png` (monitor base grille).

**Skipped / notes**
- fix.md 0.3 uses `import.meta.env.DEV`, which is Vite-only. It's written with `process.env.NODE_ENV` until Phase 1.
- `next start` doesn't work with `output: "export"`; the baseline serves `out/` with `audit/harness/static-server.js`.
