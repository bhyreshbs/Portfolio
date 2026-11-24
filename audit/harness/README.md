# Measurement harness

Playwright scripts used for the baselines and phase checks in `CHANGELOG-V2.md`. They need `playwright-core`,
which is deliberately not a project dependency: run them from a scratch folder that has it
(`npm i playwright-core`), with a production build served (`npm run build && npm run preview`, port 3100).
Browsers: the installed Chrome (`chrome.exe`, set to the RTX 3050 in Windows graphics settings) and Playwright's
cached Chromium (no Windows GPU preference, so it runs on the Intel Iris Xe).

| Script | What it does |
|---|---|
| `measure.cjs <label> <exe> <url>` | Load, renderer.info, per-frame draw calls/triangles, 10 s wheel-scroll FPS, GPU ms (via `census.cjs`), console errors, a still per camera stop (`STILLS_DIR`) |
| `trace.cjs <label> <exe> <url> [cpuThrottle]` | Chrome performance trace of load + scroll; longest main-thread tasks, and which fall before `ready` / during the preloader exit |
| `gating-checks.cjs <url> [A,B,…]` | Loading gate and tier checks: reveal after ready, 8 s cap, repeat visit, no false demotion on Iris Xe (4x CPU), stale stored tiers |
| `functional.cjs <url>` | Fonts, theme toggle and persistence, rail navigation, skills flag, reduced motion |
| `camera-check.cjs <exe> <url…>` | Camera position at each stop (park the cursor at the centre for exact `POSES` values) |
| `static-server.cjs <dir> <port>` | Minimal static server (used for the old Next export) |

Stills are only comparable when the cursor and timing match: cursor parallax moves the camera a few millimetres,
and a real mouse passing over the headed window counts as cursor input.
