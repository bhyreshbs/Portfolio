# Changelog: workbench v2 (fix.md)

Branch `workbench-v2`. Rollback point: tag `legacy-workbench` (commit 6a41dc4). Agreed order was 0 → 2 → 3 pilot → 1 → the rest; on 2026-11-24 the user asked for Phase 1 straight after Phase 0.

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
| Pixel ratio / buffer | 1.5 → 2281×1296 | 1.25 → 1901×1080 |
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

## Phase 1: Vite stack (2026-11-24)

Items 1, 2 and 3 of STACK_AUDIT.md now pass: **Vite 8.3 + React 19.2 + R3F 9.8 + drei 10.7**, **GSAP ScrollTrigger + Lenis**, **Zustand 5**, maath kept.

**Converted in place on `workbench-v2`, not in a new folder.** The branch and the `legacy-workbench` tag give the same isolation, and `git mv` keeps file history. Code moved to `src/` (`@/` now maps to `src/`).

| Next.js piece | Replacement |
|---|---|
| `next/dynamic(..., { ssr: false })` (Workbench) | `React.lazy` + `<Suspense>`, rendered only after mount |
| `next/font/google` (Geist, Geist Mono, Instrument Serif, Caveat 500) | `@fontsource` packages (`src/fonts.ts`), same CSS variables in `globals.css` |
| `next/link` (LiquidNav) | `<a>` |
| `next-themes` | `theme` in the store + `setTheme()`; inline script in `index.html` sets the class before paint (same `theme` localStorage key, colour-scheme, transitions frozen during a switch) |
| `metadata` / `viewport` | `index.html`: title, description, theme-color, viewport-fit=cover, icon, Open Graph, Twitter card, JSON-LD Person |
| `app/icon.png` route | `public/icon.png` (same URL) |
| Static HTML export | Build-time prerender (`src/entry-server.tsx` + `scripts/prerender.mjs`, React `prerender`), hydrated by `src/main.tsx`: crawlers still get every section's text |
| `process.env.NODE_ENV` | `import.meta.env.DEV / PROD` |
| `"use client"` (14 files) | removed |
| ESLint + eslint-config-next | oxlint (the current Vite template's linter), `.oxlintrc.json` |
| API routes, `NEXT_PUBLIC_*` env vars | none existed (the chat's RAG runs in the browser), so nothing to move |

**Store** (`src/state/sceneStore.ts`): `stop`, `stops`, `anchors`, `project`, `ready`, `theme`, `tier`, `dpr`, `skillFlag`. It replaces the module stores in `scenePath.ts` (stops and anchors), `skillsTerminal.ts` (flag) and `sceneDirty.ts` (deleted). Per-frame values stay out of React: `scrollRef` (scroll position) and the scene change counter (`markSceneDirty` / `sceneVersion`). `lowEnd.ts` keeps its detection but publishes the tier through the store. `ready` is set when `compileAsync` finishes, ready for the Phase 2 loading gate.

**Scroll** (`src/scroll/setupScroll.ts`): Lenis runs on GSAP's ticker and feeds `ScrollTrigger.update`; one trigger per `[data-stop]` section sets `stop`; a page trigger writes `scrollRef`. The path maths in `scenePath.ts` is unchanged and now reads `scrollRef.y`. The low tier (which includes reduced motion) keeps native scroll, as before.

**Deprecations avoided / fix.md snippets corrected**
- Vite 8 deprecates `build.rollupOptions` → `build.rolldownOptions`. Rolldown deprecates `output.manualChunks` (and never supported its object form) → `output.codeSplitting.groups`. Both checked against the installed type definitions.
- Code-splitting groups pull in their dependencies by default. That put `zustand` (shared by R3F and the store) into the r3f chunk and made the first paint preload three.js (1.3 MB). `includeDependenciesRecursively: false` fixes it: first paint now preloads only the app, React, GSAP and Motion (~200 kB gzip). three.js and R3F load lazily with the scene, as under Next.
- Extra vendor groups (react, motion, gsap) cut the app chunk from 569 kB to 113 kB. `chunkSizeWarningLimit: 1024` covers three.js only (995 kB, cannot be split, lazy-loaded); every other chunk is under 200 kB.
- 1.6 Invalidator: the plan tested `scrollRef.velocity > 0.5`, but ScrollTrigger's velocity keeps its last value after scrolling stops, so the canvas would never idle. It now invalidates when `scrollRef.y` changes, plus on any store change.
- 1.5 cleanup kills only its own triggers (not `ScrollTrigger.getAll()`) and removes its ticker callback.
- DOM scroll listeners (SceneRail, FlipHint) read `window.scrollY` directly: `scrollRef` is written on ScrollTrigger's rAF batch and can be one event behind inside a native `scroll` handler.
- 1.8 `vercel.json`: no catch-all rewrite (no client-side routes; it would turn every broken link into a 200 homepage). Hashed `/assets/*` and versioned `/models/*` are immutable; `/draco` and `/basis` get one week, because their file names are not versioned.
- TypeScript 7 template flags: `erasableSyntaxOnly` rejected the parameter property in `RestAntialiasRenderer` (now a plain field).
- Lint: fixed an impure `new Date()` during render (footer year moved to a module constant, `suppressHydrationWarning` on that span for the New Year edge). Turned off `jsx-a11y/prefer-tag-over-role`: the skills/graphics radio groups and the chat dialog use valid ARIA roles, and switching to `<input type=radio>` / `<dialog>` would change markup and behaviour in a no-visual-change migration.
- Kept Tailwind 3.4 (the `v3-lts` line, not deprecated); a Tailwind 4 move would mix an upgrade into the migration.

**Checks** (production build via `vite preview`, same harness as the baseline)
- `npx tsc -b`, `npm run lint`, `npm run build`: 0 errors, 0 warnings. No direct dependency is deprecated; `npm ls` is clean.
- Console errors/warnings: **0** on both GPUs, in production and in dev, including hydration. The only dev message is framer-motion's informational notice when the device has reduced motion on; it is stripped from production builds and appeared under Next too.
- Functional: fonts, theme toggle + persistence across reload, rail navigation through Lenis, skills flag, and reduced motion (lite tier, native scroll, camera still follows) all pass in production and dev.

| Same session, alternating runs | Next export | Vite build |
|---|---|---|
| Iris Xe: avg FPS (2 runs) | 57.3 / 57.4 | 57.4 / 57.2 |
| Iris Xe: p95 | 17.2 / 17.2 ms | 17.1 / 17.5 ms |
| RTX 3050: avg FPS / p95 | 59.6 / 16.9 ms | 59.5 / 16.9 ms |
| GPU ms per frame (RTX / Iris) | 3.01 / 8.0–9.7 | 2.6–3.1 / 7.6–8.3 |
| Load to scene ready | 3.4–3.9 s | 3.2–4.0 s |

FPS is no worse than baseline. One early Vite run showed an Iris Xe p95 of 32.8 ms; it was noise. On a 60 Hz panel every frame is 16.7 or 33.3 ms, so p95 flips whenever slightly more than 5% of frames miss vsync, and repeated runs of both builds sit at ~17 ms.

**Visuals** (`audit/stills/phase1/` vs `audit/stills/before/`)
- Iris Xe: all five stops pixel-identical (≤ 0.15% of pixels differ, antialiasing noise).
- RTX 3050: the desk stop is identical. The other four differ by 1.6–5.8%, all along object edges. Cause: cursor parallax. With the cursor at the screen centre (parallax zero), both builds put the camera exactly on the `POSES` values at every stop. With the cursor off-centre, the Vite camera lands exactly where the parallax formula says, while the old build's frame loop sometimes stopped redrawing before the parallax easing finished after a programmatic scroll. That's a few millimetres of camera position; text and layout are identical.
- A first capture showed every font falling back to Times: the `:root` font variables had not been written (CRLF line endings defeated a scripted insert). Fixed and re-verified (`document.fonts.check` passes; computed families are Geist / Instrument Serif).

## Phase 2: Loading gate, per-frame hygiene, quick wins (2026-11-24)

### 2.4 The "200 ms stall": explained, and the real one fixed
Chrome performance traces of the production build (`audit/harness/trace.cjs`), load + full wheel scroll, both GPUs:
- **During scrolling there was no stall.** The longest main-thread task was 6.8 ms (RTX) / 9.2 ms (Iris Xe). The 200 ms in DIAGNOSTIC_REPORT.md was a dev-mode measurement.
- **At load there was a 2.0 s freeze on both GPUs.** R3F's first frames drew the scene while `compileAsync` was still compiling, so three.js compiled the same shaders synchronously (`GetProgramiv` waits). The preloader animation froze with it. Now nothing is drawn before `ready`, plus one hidden warm-up draw for the shadow-depth shaders that `compileAsync` doesn't cover:

| Long tasks at load (> 50 ms) | Before | After |
|---|---|---|
| RTX 3050 | 2,035 + 588 + 195 ms | 606 + 335 + 135 + 77 ms, **all before `ready`** |
| Iris Xe | 2,014 + 197 + 82 ms | 331 + 154 + 58 ms, **all before `ready`** |
| During the preloader's exit (> 16.7 ms) | n/a | **none** on either GPU |
| During scrolling (max task) | 6.8 / 9.2 ms | 5.3 / 8.4 ms |

The remaining load tasks happen while the preloader sits still: WebGL context creation (~600 ms on the RTX, GPU-process start-up, unavoidable) and drei `Environment` building its reflection map in a React commit (~330 ms). The terminal texture was not a stall (≤ 30 redraws/s now, see 2.5).

### 2.1 Real loading gate (items 21, 22)
- `ReadyGate` (in the scene's Suspense) waits for every model and for `useProgress` to finish, runs `compileAsync`, does one hidden warm-up draw, then sets `ready` on the next frame. `SceneRenderer` draws nothing before `ready`; the canvas fades in over 500 ms when it flips.
- The Preloader waits for `ready` (min 600 ms, max 8 s), its bar follows the real asset progress (published by `LoadProgress`; drei isn't imported outside the scene chunk, so three.js stays out of the first paint), then slides out as before and sets `revealed`.
- Entrances are now relative to the reveal instead of fixed delays tuned to the old 1.8 s preloader: hero text +0.5 s, nav +0.6 s, rail +0.8 s, camera intro +0.3 s (each the old delay minus 1.8 s). Repeat visits keep their old short delays and have no preloader; the canvas fades in when ready.
- `/media/profile.webp` is preloaded with the models (`useTexture.preload`).
- Checks (`gating-checks.cjs`): first visit ready 1.9 s → reveal 3.05 s → hero text 3.75 s; models held 12 s → page revealed at the 8 s cap and the scene fades in later; repeat visit has no preloader. Same in dev.

### 2.2 No false demotion (F4, item 23 interim)
- The frame monitor starts 1.5 s after `ready`, downgrades only after **two** bad windows in a row, and **upgrades** after two good windows in which the scene was actually drawing (`renderStats.frames`). An idle page proves nothing with on-demand rendering. It never goes above the hardware-detected cap, which is now stored with the result (`tier|time|cap`). Before, a false demotion was stored for 7 days with no way back.
- Checks: Iris Xe with 4× CPU throttle on a fresh profile stays `mid` for 30 s after ready; an old-format stored `low` is re-detected as `mid`; a stored `low` with cap `medium` climbs back to `mid` while scrolling smoothly.

### 2.3 GPU selection
- README: the Windows graphics-settings steps for `msedge.exe` / `chrome.exe`.
- In dev or with `?perf`, the console logs `[workbench] GPU: …` at startup (`console.info`).

### 2.5 No allocation in useFrame (item 25)
Every `useFrame` in the project, audited:

| Frame callback | Finding | Fix |
|---|---|---|
| `LaptopOnStand` (objects.tsx) | Built the command string and a new array of line objects **every frame** while at Skills; `Object.assign` with an object literal on arrival | Built once per flag (`runFor`, cached) and stored on the run ref; arrival assigns fields. Redraw only when the text changes, at most 30/s. The canvas redraw loop no longer slices the output array. |
| `Rig` (Scene.tsx) | `Vector3.set(...tuple)` spread calls ×4 per frame; array destructuring of the dev pose | `fromArray`; index access |
| `RestAntialiasRenderer.frame` (Scene.tsx) | Array destructuring of the jitter pair per sample | Index access |
| `Polaroid` (objects.tsx) → `fadeStand` | `for…of` over the stand meshes every frame (iterator) | Index loop |
| `ShadowUpdater`, `SceneRenderer` (Scene.tsx) | New in this phase; no allocation | n/a |
| maath `easing.damp3` (called by Rig) | Checked: uses module-level scratch vectors | n/a |

What remains: allocations inside three.js's own `render()` and in the canvas 2D redraw of the terminal (a substring and a `measureText` result, at most 30 times a second while it types). These are outside the frame loop's own code.

### 2.6 Interim quick wins (removed again in Phase 4)
Phases 3–4 (two-theme bakes plus the pilot sign-off) will take more than a week, so these were done:
- **F2:** rest AA on the medium tier too. On the Iris Xe the monitor base's ribbed grille no longer shows moiré at rest, and the bezel edges are smooth.
- **F5:** shadow map drawn only when the scene changes (`ShadowUpdater`, driven by `sceneVersion`: models in, polaroid moving, theme, tier), not on every moving frame.
- **F6:** transmission off at runtime (`prepareMaterial` in models.tsx). Only `ABXY_Button` used it (45%, near-black, glossy, clear-coated), so it reads the same opaque at desk distance, and the per-frame transmission pre-pass is gone.
- **F9 skipped on purpose.** It would drop the RTX pixel ratio from 1.5 to 1.25. The production baseline shows the RTX within its GPU budget, F9 would add motion aliasing (the original complaint), and fix.md 4.5 reverses it ("rendering above device ratio … acts as supersampling").

| Per moving frame | Phase 1 | Phase 2 |
|---|---|---|
| Draw calls / triangles | 390 / 1,122,879 | **136 / 375,360** |
| GPU ms, RTX 3050 | 3.08 | **1.68–1.89** |
| GPU ms, Iris Xe | 8.67 | **6.49** |
| Scroll FPS / p95, RTX | 59.6 / 16.9 ms | 59.6–59.7 / 16.9 ms |
| Scroll FPS / p95, Iris Xe | 56.7 / 33.2 ms | 58.7 / 16.9 ms |
| Console errors / warnings | 0 | 0 |

(GPU ms for Phase 2 is the harness's `noShadowRedraw` figure, which is now what a moving frame costs; `full` forces a shadow redraw on every frame.)

### 2.7 Clean-up (F10–F12)
- The heavy unused PNGs had already left `/public` in the pre-Phase-0 housekeeping (now in the git-ignored `assets-src/renders/`).
- Dead code removed: `woodTexture`, `keyboardTexture`, `gameCoverTexture` and their `roundRect` helper; `useGlb`'s now-unused `drop` option.
- Polaroid: `scripts/assets/strip-polaroid.mjs` writes `public/models/v2/polaroid.v1.glb` without the card and placeholder photo: **175 KB → 5 KB**, Draco, 3 meshes / 3 materials / 0 textures. It's the first v2 asset, and `npm run check:assets` passes on it. The original GLB is untouched (rule 3). New devDependency: `@gltf-transform/functions`.
- Anisotropy 8 on the profile photo and on every GLB texture.
- The laptop's idle terminal now shows Vite instead of "Next.js 16.2 (Turbopack)".

### Visuals
`audit/stills/phase2/` vs `phase1/`: Iris Xe within 0.03–0.21% at every stop (rest AA smooths edges); RTX desk 0.06%. The RTX's other stops differ by cursor parallax only: with the cursor centred, the camera sits exactly on `POSES` at every stop, and with it off-centre it matches the parallax formula to 4 decimals.

Harness fix: stills now wait for scrolling to settle first. A `window.scrollTo` issued while Lenis was still gliding from the wheel test was overridden by Lenis, so one "desk" still was taken at Work. Plain `scrollTo` on a settled page works (verified).

### Done-when
- Reveal only after `ready`: ✅ (plus an 8 s cap for slow networks)
- No false demotion on Iris Xe: ✅ (4× CPU throttle, fresh profile, stays `mid`)
- 200 ms stall explained and gone: ✅ (it was dev-mode; the real 2 s load freeze is fixed)
- Zero allocations in `useFrame`: ✅ for the project's own frame code (table above)
- `/public` clean: ✅
