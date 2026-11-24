# Stack Audit: Workbench vs Target Architecture

Audit date: 2026-11-24. This is a report only: no files were modified, installed or deleted. The GLB numbers come from `npx @gltf-transform/cli@4.5.1 inspect`, run earlier today on the same, unchanged files. Runtime numbers (lights, materials, shadow casters) come from a live Playwright scene census in the same session (see `DIAGNOSTIC_REPORT.md`).

## Summary score: **10 of 28 done** (✅ 10 · ⚠️ 13 · ❌ 5 · ❓ 0)

Items 24 and 26 count as done because they don't apply: there is no raycasting and there are no videos.

## Per-file asset data (items 5, 7, 8, 9)

| File | Size | Meshes | Materials | Textures (max px) | Triangles | Compression |
|---|---:|---:|---:|---|---:|---|
| `public/controller/kreo-surge-ultra.glb` | 434 KB | 57 | 26 | 0 | 109,778 | Draco |
| `public/laptop/laptop-stand.glb` | 497 KB | 244 | 14 | 0 | 77,373 | Draco |
| `public/monitor/lenovo-monitor.glb` | 310 KB | 155 | 22 | 0 | 53,575 | Draco |
| `public/headphones/headphones.glb` | 130 KB | 38 | 10 | 0 | 42,368 | Draco |
| `public/keyboard/keyboard.glb` | 234 KB | 158 | 10 | 1 (512², PNG) | 41,569 | Draco |
| `public/tablet/oneplus-stylo-2.glb` | 30 KB | 6 | 4 | 0 | 13,748 | Draco |
| `public/mouse/portronics-mouse.glb` | 57 KB | 13 | 6 | 0 | 12,852 | Draco |
| `public/monitor/penstand.glb` | 51 KB | 28 | 11 | 0 | 10,848 | Draco |
| `public/tablet/oneplus-pad-3.glb` | 42 KB | 15 | 9 | 0 | 7,088 | Draco |
| `public/desk/desk.glb` | 21 KB | 8 | 3 | 0 | 4,104 | Draco |
| `public/polaroid/polaroid.glb` | 175 KB | 5 | 5 | 1 (1024², JPEG) | 1,010 | Draco |

## Checklist

| # | Item | Status | Evidence (file:line) | Fix |
|---|---|---|---|---|
| **STACK** |||||
| 1 | Vite + React + R3F + drei | ⚠️ | **Next.js 16.2.12** (`package.json`, `next.config.ts`), not Vite. R3F 9.8 and drei 10.7 are present. The scene loads client-only through `dynamic(..., { ssr: false })` (`components/workbench/Workbench.tsx:9`) | Keep Next. The scene is already isolated client-side, so Vite adds nothing here. |
| 2 | GSAP ScrollTrigger or drei ScrollControls | ⚠️ | Neither. Scroll is **Lenis** (`components/providers/SmoothScrollProvider.tsx:20-30`) plus a custom DOM-anchored path (`utils/scenePath.ts:179-194`). GSAP is only used for the preloader (`components/ui/preloader/Preloader.tsx:21`) | Keep: it's functionally equivalent and lets HTML sections drive the camera. Only switch if you want ScrollTrigger's tooling. |
| 3 | Zustand / shared section state | ⚠️ | No Zustand. Module-level stores with `subscribe`: `utils/scenePath.ts:157` (current stop and progress), `utils/skillsTerminal.ts:27`, `utils/sceneDirty.ts` | Optional: wrap `scenePath` in a Zustand store if more components need the current section reactively. |
| 4 | maath installed and used | ✅ | `package.json` (`maath ^0.10.8`); `components/workbench/Scene.tsx:7, 187-188` | — |
| **ASSETS** |||||
| 5 | Static desk objects merged into 1–3 meshes | ⚠️ | Files are **not** merged (5–244 meshes each; see table). They are merged **at runtime**, one mesh per material, in `components/workbench/models.tsx:561-588`, giving 133 scene meshes from 127 materials | Join static parts in Blender by material, then atlas to 1–3 materials per object; or run `npx @gltf-transform/cli join in.glb out.glb` after flattening. |
| 6 | Baked lighting | ❌ | No lightmaps or atlases in any GLB (textures: 0 in 9 of 11 files). Shading is all real-time: `Scene.tsx:471-485`, `objects.tsx:98, 105, 223`, `Scene.tsx:422` | Bake Combined/Diffuse+AO in Blender into one atlas per object and export as the base colour. |
| 7 | Textures ≤ 2048 px; 1024 mobile variants | ⚠️ | Nothing over 2048 (largest live texture: 1600×900 canvas, `components/workbench/textures.ts:68`; unused `woodTexture` is 2048×1024, `textures.ts:38`). **No 1024 variants** exist | Once baked, export 2048 and 1024 versions of each atlas and pick one by tier. |
| 8 | meshopt/Draco + KTX2 | ⚠️ | Draco on all 11 GLBs ✔ (decoder self-hosted, `models.tsx:12`). **No KTX2** (two embedded PNG/JPEG textures) | Once textures are baked: `npx @gltf-transform/cli uastc in.glb out.glb` (or `etc1s` for colour), then add `useGLTF` KTX2 loader support. |
| 9 | GLB size per file, none > 3 MB | ✅ | Largest is 497 KB (`laptop-stand.glb`); total ≈ 2.0 MB | — |
| 10 | Screens separate; moving parts separate | ✅ | Monitor `Screen` kept out of merging (`objects.tsx:67`); laptop `Screen` likewise (`objects.tsx:163`); controller and mouse are their own GLBs (`models.tsx:110-117`) | — |
| **RENDERING** |||||
| 11 | antialias, high-performance, dpr in [1, 2] | ✅ | `Scene.tsx:462` (`antialias: true, powerPreference: "high-performance"`); dpr per tier 1.25–2 (`Scene.tsx:203-207`) | (Optional: `high` floors at 1.5, above your 1.25 screen; `Math.min(deviceDpr(), 2)`.) |
| 12 | MeshBasicMaterial with baked textures | ❌ | Runtime: **110 MeshStandard, 14 MeshPhysical, 3 MeshBasic**. Standard: every GLB, plus `objects.tsx:49` (wall), `302` (mouse pad), `454, 458, 462, 467` (polaroid card). Physical (from glTF extensions): clearcoat in desk, headphones, monitor, tablet, penstand, controller; sheen in headphones; anisotropy in laptop; **transmission** on controller `ABXY_Button`. Basic: `objects.tsx:95, 220, 347` (screens). Plus ShaderMaterial for the AA quad (`Scene.tsx:262`) | After baking, swap in `useGlb()` (`models.tsx:618`): `mesh.material = new MeshBasicMaterial({ map: baked })`. |
| 13 | Lights and shadow casters = 0 | ❌ | **6 lights**: ambient `Scene.tsx:471`, directional `Scene.tsx:473`, RectArea `objects.tsx:98`, Spot (casts, 2048²) `objects.tsx:105-120`, Point `Scene.tsx:422`, Point `objects.tsx:223`; plus Environment `Scene.tsx:406`. **125 shadow-casting meshes** (`models.tsx:620-621`, `objects.tsx:452`) | Bake, then delete the lights and `shadows` from `<Canvas>` (`Scene.tsx:456`). |
| 14 | Anisotropy 8 + mipmaps | ⚠️ | Canvas textures: anisotropy 8 and mipmaps on (`textures.ts:27, 141, 360`). The photo (`objects.tsx:399`) and the GLB knob texture are anisotropy 1 | `t.anisotropy = 8` at `objects.tsx:400`, and set it in `useGlb()` for GLB maps. |
| 15 | No post-processing, or EffectComposer multisampling 4 | ✅ | No EffectComposer. Custom jittered rest-AA accumulation instead (`Scene.tsx:245-401`) | — |
| **SCROLL AND CAMERA** |||||
| 16 | Camera shots: wide desk, keyboard, monitor, controller, pen stand | ⚠️ | `POSES` at `Scene.tsx:45-75`: desk (wide), about (polaroid), skills (laptop), work (monitor), contact (wide). **No keyboard, controller or pen-stand shots** | Add `POSES` entries plus `SceneStop`s if those objects should get sections. |
| 17 | Damped camera, not raw scroll | ✅ | `easing.damp3` on position and target, `Scene.tsx:186-189`; smootherstep between stops, `utils/scenePath.ts:170` | — |
| 18 | Monitor texture crossfade in projects section | ❌ | The monitor only shows a static wallpaper (`objects.tsx:69, 95`); no per-project texture or blend shader | Add a 2-texture `ShaderMaterial` (`mix(texA, texB, uFade)`) on the monitor screen plane, driven by the hovered/active project. |
| **PROJECTS ON MONITOR** |||||
| 19 | VideoTexture/KTX2 screenshots, toneMapped false | ❌ | No video or screenshots. The screen material does use `toneMapped={false}` (`objects.tsx:95`) | Export project screenshots as KTX2 (or a short muted WebM) and feed them into the item 18 shader. |
| 20 | Project text as real HTML | ✅ | `components/workbench/panels.tsx:217-240` (`<h3>`, `<p>`, `<a>`). No `Text`, `Text3D` or troika anywhere | — |
| **PERFORMANCE** |||||
| 21 | Preloaded behind a loading screen | ⚠️ | `useGLTF.preload` for every model (`models.tsx:121`) ✔. But the loading screen is a **fixed ~1.8 s GSAP timeline** (`Preloader.tsx:21-31`) that doesn't wait for assets, and `/media/profile.webp` isn't preloaded (`objects.tsx:394`) | Gate the preloader exit on drei `useProgress().active === false` plus a compile-done flag; add `useTexture.preload("/media/profile.webp")`. |
| 22 | `gl.compile` before reveal | ⚠️ | `gl.compileAsync(scene, camera)` at `Scene.tsx:221` ✔, but nothing waits for it before the page is revealed | Set a "scene ready" flag in its `.then()` and have the preloader wait on it. |
| 23 | drei PerformanceMonitor or AdaptiveDpr | ⚠️ | Neither. A custom tier system with a runtime frame monitor (`utils/lowEnd.ts:127-157`) picks the tier once; it can't raise dpr back up and judges frames during load | `<PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(1.5)} />` around the scene, or start the existing monitor only after compile. |
| 24 | Raycast simple hitboxes / BVH | ✅ | No raycasting: the canvas container is `pointer-events-none` (`Workbench.tsx:33`) and no mesh has `onClick`/`onPointer*` | — |
| 25 | No allocation in `useFrame` | ⚠️ | Allocates each frame while the Skills stop is active: `objects.tsx:190-191` (`skillCommand()` string, `skillLines()` builds a new array of objects); `objects.tsx:180` (object literal on arrival only). Camera rig and rest AA are clean (scratch vectors at `Scene.tsx:105`) | Memoise `command`/`output` per flag (compute once when `r.flag` changes and store them on `run.current`). |
| 26 | Off-screen videos paused | ✅ | No videos in the scene | — |
| **MOBILE AND ACCESSIBILITY** |||||
| 27 | Mobile: dpr 1.5, 1K textures, images not video | ⚠️ | Touch devices are capped at the `medium` tier (`utils/lowEnd.ts:110`) → dpr 1.25–1.5, 1024² shadows (`Scene.tsx:205, 448`). No 1K texture variants; no video anyway | Add 1K atlas variants with item 7. (Your targets are laptop and tablet, so tablets are what matter here.) |
| 28 | prefers-reduced-motion | ✅ | Forces the `low` tier (`utils/lowEnd.ts:102`) → camera snaps without intro or damping (`Scene.tsx:447, 176-180`), no Lenis (`SmoothScrollProvider.tsx:15`); hero honours `useReducedMotion` (`components/hero/CinematicHero.tsx:73`) | — |

Side note: `woodTexture`, `keyboardTexture` and `gameCoverTexture` in `textures.ts:37, 228, 252` are dead code.

## Top 5 gaps for aliasing and frame drops (fix in this order)

1. **Shadows and lights every frame (item 13).** Quick win first: render the 2048² shadow map once instead of on every moving frame (`Scene.tsx:316`), and stop small props from casting. Measured −1.55 ms per frame on the RTX 3050.
2. **Physical materials, transmission first (item 12).** Set `ABXY_Button` Transmission to 0 in Blender. That one material forces a full extra scene pass (−0.8 ms on RTX, −1.5 ms on Iris Xe). Clearcoat, sheen and anisotropy also drive the specular shimmer you see in motion.
3. **Unmerged, over-detailed geometry (item 5).** Merge and decimate in Blender, and replace sub-pixel vents, grilles and ribs with textures. This is the moiré MSAA can't fix, and it cuts ~100 k of 375 k triangles (controller body, hidden label, knob logo).
4. **The loading screen doesn't wait for assets or shader compile (items 21–23).** Gate the reveal on `useProgress` and `compileAsync`, then let a PerformanceMonitor adjust dpr. This prevents first-scroll stalls and stops the frame monitor from demoting the Iris Xe to the `lite` tier (no AA, no shadows) during load.
5. **Baked lighting with MeshBasicMaterial (items 6, 12, 7, 8).** This is the end state: one baked atlas per object, MeshBasic, KTX2 at 2048 and 1024 px, zero lights. It removes the per-pixel lighting cost (GPU time is fill-bound: 8.4 ms at dpr 1.5 vs 4.8 ms at 1.0) and all specular aliasing.
