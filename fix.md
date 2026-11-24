# fix.md: Workbench portfolio, path to 28/28

Goal: a scroll-driven 3D desk that renders with **no aliasing in motion, no frame drops, no lag**, on a laptop RTX 3050, an Intel Iris Xe iGPU, and a tablet. Every item of `STACK_AUDIT.md` is closed, and every finding of `DIAGNOSTIC_REPORT.md` is resolved.

Framework change (Next.js to Vite) is allowed and is included as Phase 1.

---

## 0. How to use this file (rules for Claude Code)

1. Work on a branch: `git checkout -b workbench-v2`. Tag the current state first: `git tag legacy-workbench`.
2. Do **one phase at a time**. At the end of each phase run its "Done when" checks, commit, and **stop and report** before starting the next one.
3. Never modify or delete original Blender source files or GLBs. Write new assets to `public/models/v2/`. Keep originals in `assets-src/` (git-ignored if large).
4. Ask before installing anything globally or installing system tools (KTX-Software `toktx`, Blender add-ons). Project-local `npm i` is fine when a phase calls for it.
5. Names in the current code (`Screen`, `Vent_*`, `ABXY_Button`, `Knob_logo`) will disappear when meshes are merged and baked. Whenever a GLB changes, update the code that looks up those names.
6. Measure on **production builds only** (`vite build && vite preview`). Dev-mode numbers are pessimistic and misleading.
7. After each phase, append a short entry to `CHANGELOG-V2.md`: what changed, measured before/after numbers, anything skipped and why.

### Honest expectations

- Moving Next.js to Vite will **not** make the site faster by itself. It removes framework weight and makes the stack match the target. The speed comes from Phases 2 to 4.
- Baking replaces photoreal real-time lighting with pre-computed lighting. With good bakes it looks as good or better, but it **is a visual change**. Pilot on one object first (Phase 3, step 3.1) and get sign-off before baking everything.
- The site has a light and a dark theme. Baked lighting is frozen, so **each theme needs its own bake** (two atlas sets).

---

## 1. Budgets (the acceptance numbers)

| Metric | Target | Today |
|---|---|---|
| Draw calls per frame (all passes) | **≤ 30** (aim 15) | 390 |
| Triangles per frame | **≤ 300k** (aim 150k) | 1.12M (375k × 2 passes) |
| Real-time lights | **0** | 6 |
| Shadow-casting meshes | **0** | 125 |
| Material types | **MeshBasicMaterial** + screen ShaderMaterial only | 110 Standard, 14 Physical |
| Each GLB | **≤ 3 MB** (aim < 1 MB) | ≤ 497 KB (already OK) |
| Any texture | **≤ 2048 px**, 1024 variant for mobile | OK, no 1K variants |
| GPU time per frame, RTX 3050 | ≤ 3 ms | 8.4 ms |
| GPU time per frame, Iris Xe | ≤ 6 ms | 10.9 ms |
| p95 frame time while scrolling, RTX 3050, 60 Hz | ≤ 16.8 ms, zero frames > 33 ms | 2 frames > 33 ms, worst 200 ms |
| p95 frame time, Iris Xe | ≤ 20 ms | 33 ms |
| p95 frame time, 4× CPU throttle | ≤ 33 ms | not measured |
| Console errors/warnings | 0 | 0 |

---

## 2. Traceability: 28 audit items to phases

| # | Item | Phase |
|---|---|---|
| 1 | Vite + React + R3F + drei | 1 |
| 2 | GSAP ScrollTrigger | 1, 5 |
| 3 | Zustand shared state | 1 |
| 4 | maath | already done, keep |
| 5 | Static objects merged into 1 to 3 meshes | 3 |
| 6 | Baked lighting | 3, 4 |
| 7 | Textures ≤ 2048, 1024 variants | 3 |
| 8 | Draco/meshopt + KTX2 | 3, 4 |
| 9 | GLB ≤ 3 MB | 3 |
| 10 | Screens and moving parts separate | 3 |
| 11 | Canvas flags (AA, high-performance, dpr) | 4 |
| 12 | MeshBasicMaterial + baked textures | 4 |
| 13 | Zero lights, zero shadow casters | 4 |
| 14 | Anisotropy 8, mipmaps | 4 |
| 15 | No post-processing (or multisampling 4) | 4 |
| 16 | Camera shots: wide desk, keyboard, monitor, controller, pen stand | 5 |
| 17 | Damped camera | 5 (keep) |
| 18 | Monitor crossfade shader | 6 |
| 19 | KTX2 screenshots, `toneMapped={false}` | 6 |
| 20 | Project text as real HTML | 6 (keep) |
| 21 | Preload behind a real loading screen | 2 |
| 22 | `gl.compile` before reveal | 2 |
| 23 | PerformanceMonitor | 2, 4 |
| 24 | Raycast against simple hitboxes | 7 |
| 25 | No allocation in `useFrame` | 2 |
| 26 | Off-screen videos paused | 7 (hook ready, no videos used) |
| 27 | Mobile: dpr cap, 1K textures, stills | 7 |
| 28 | `prefers-reduced-motion` | 7 (keep) |

Findings from `DIAGNOSTIC_REPORT.md` (F1 to F12) are covered as follows. F1 by Phases 3 and 4. F2 by Phase 4. F3 by Phase 3. F4 by Phase 2. F5 and F6 by Phase 4, with interim fixes in Phase 2. F7 by Phase 3. F8 by Phase 3. F9 by Phase 4. F10 to F12 by Phase 2.

---

## Phase 0: Baseline and guardrails (about 2 hours)

Goal: have numbers to beat and tooling that fails loudly when a budget is broken.

0.1 Create the branch and tag (see rules).

0.2 Save a baseline from a **production build** of the current Next.js app:
- Run `next build && next start`.
- Reuse the Playwright measurement from the earlier audit (scratch folder, no project install) to record, for Chrome (RTX) and Playwright Chromium (Iris Xe): renderer string, `renderer.info` (calls, triangles, textures, programs), scroll FPS, p50/p95/p99, frames > 33 ms, GPU ms per frame.
- Save the results to `audit/baseline.json` and one still screenshot per scroll stop to `audit/stills/before/`.

0.3 Expose the renderer for measurement, in dev and when the URL has `?perf`:
```ts
// inside <Canvas onCreated>
if (import.meta.env.DEV || location.search.includes('perf')) (window as any).__gl = gl
```

0.4 Add `perf-budget.json` with the table from section 1, and a script `scripts/check-assets.mjs` that reads every GLB under `public/models/v2/` with `@gltf-transform/core` (project devDependency) and **fails** if any GLB is > 3 MB, any texture > 2048 px, total triangles > 300k, or a GLB has a material that is not unlit-compatible. Wire it as `npm run check:assets`.

Done when: `audit/baseline.json` and the before-stills exist, and `npm run check:assets` runs (it may fail on the old assets; that is expected).

---

## Phase 1: Move to the target stack (items 1, 2, 3) (about 1 day)

Goal: Vite + React + R3F + drei + GSAP ScrollTrigger + Zustand + maath, with **no visual change**.

Before starting, inventory what Next provides, and replace each piece:

| Next feature in use | Vite replacement |
|---|---|
| `next/dynamic(..., { ssr: false })` (`Workbench.tsx:9`) | `React.lazy` + `<Suspense>` |
| `next/image` | plain `<img width height loading decoding="async">` |
| `next/font` | `@fontsource/*` packages or `@font-face` with `font-display: swap` |
| `next/link`, routing | `<a>`; add `react-router` only if there are several real pages |
| `metadata` / head | `index.html` meta tags (title, description, OG, JSON-LD) |
| `app/api/*` route handlers, server actions | Vercel serverless functions in `/api/*.ts` (same logic, moved) |
| `NEXT_PUBLIC_*` env vars | `VITE_*` and `import.meta.env` |
| `"use client"` directives | delete |

Steps:

1.1 Scaffold in a **new folder** and move code over (do not convert in place):
```bash
npm create vite@latest workbench-vite -- --template react-ts
cd workbench-vite
npm i three @react-three/fiber @react-three/drei maath gsap lenis zustand
npm i -D @types/three
# if the project uses Tailwind: npm i tailwindcss @tailwindcss/vite
```
Pin `react`, `react-dom`, `three`, `@react-three/fiber` and `@react-three/drei` to the versions in the current `package.json` first, to avoid mixing a migration with an upgrade.

1.2 `vite.config.ts`:
```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],            // add tailwindcss() here if used
  assetsInclude: ['**/*.glb', '**/*.ktx2'],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: { manualChunks: { three: ['three'], r3f: ['@react-three/fiber', '@react-three/drei'] } },
    },
  },
})
```

1.3 Move `components/`, `utils/`, `public/`. Fix imports (`@/` alias via `resolve.alias` and `tsconfig` paths).

1.4 **Zustand store** (item 3). Replace the module-level stores in `utils/scenePath.ts:157`, `utils/skillsTerminal.ts:27` and `utils/sceneDirty.ts` with one store:
```ts
// src/state/sceneStore.ts
import { create } from 'zustand'
export type Stop = 'desk' | 'about' | 'skills' | 'keyboard' | 'work' | 'play' | 'contact'

interface SceneState {
  stop: Stop              // current section (React components may subscribe)
  project: number         // active project index on the monitor
  ready: boolean          // assets loaded and shaders compiled
  theme: 'dark' | 'light'
  tier: 'low' | 'mid' | 'high'
  dpr: number
  set: (p: Partial<Omit<SceneState, 'set'>>) => void
}
export const useScene = create<SceneState>((set) => ({
  stop: 'desk', project: 0, ready: false, theme: 'dark', tier: 'high', dpr: 1.5,
  set: (p) => set(p),
}))

// Scroll progress changes every frame. Do NOT put it in React state.
export const scrollRef = { progress: 0, velocity: 0 }
```
Rule: React components may subscribe to `stop`, `project`, `ready`, `theme`. Anything per frame (progress) is read in `useFrame` from `scrollRef` and never triggers a re-render.

1.5 **Scroll with GSAP ScrollTrigger + Lenis** (item 2). Keep Lenis for the smoothing feel and drive ScrollTrigger from it:
```ts
// src/scroll/setupScroll.ts
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { useScene, scrollRef, type Stop } from '../state/sceneStore'

gsap.registerPlugin(ScrollTrigger)

export function setupScroll(reduced: boolean) {
  let lenis: Lenis | null = null
  if (!reduced) {
    lenis = new Lenis({ lerp: 0.1 })
    lenis.on('scroll', ScrollTrigger.update)
    gsap.ticker.add((t) => lenis!.raf(t * 1000))
    gsap.ticker.lagSmoothing(0)
  }
  // one trigger per section: <section data-stop="skills">
  document.querySelectorAll<HTMLElement>('[data-stop]').forEach((el) => {
    ScrollTrigger.create({
      trigger: el, start: 'top 60%', end: 'bottom 60%',
      onToggle: (s) => s.isActive && useScene.getState().set({ stop: el.dataset.stop as Stop }),
    })
  })
  // global progress 0..1 for the camera path
  ScrollTrigger.create({
    start: 0, end: 'max',
    onUpdate: (s) => { scrollRef.progress = s.progress; scrollRef.velocity = s.getVelocity() },
  })
  return () => { lenis?.destroy(); ScrollTrigger.getAll().forEach((t) => t.kill()) }
}
```
Keep the existing DOM-anchored path maths from `utils/scenePath.ts:170-194` (smootherstep between stops). Only replace its scroll source with `scrollRef`.

1.6 Keep `frameloop="demand"`. Call `invalidate()` from a small component that subscribes to the store and to `gsap.ticker` while scrolling:
```tsx
function Invalidator() {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const onTick = () => { if (Math.abs(scrollRef.velocity) > 0.5) invalidate() }
    gsap.ticker.add(onTick)
    const unsub = useScene.subscribe(() => invalidate())
    return () => { gsap.ticker.remove(onTick); unsub() }
  }, [invalidate])
  return null
}
```

1.7 SEO: put real `<title>`, description, Open Graph tags and JSON-LD in `index.html`. Section text is real HTML in the DOM. If the site must be crawlable without JS, add build-time prerendering (check the current maintenance status of `vite-react-ssg` before adopting) or a static `<noscript>` summary.

1.8 Vercel: `vercel.json`:
```json
{
  "rewrites": [{ "source": "/((?!api/|models/|basis/|draco/|assets/).*)", "destination": "/index.html" }],
  "headers": [
    { "source": "/models/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] },
    { "source": "/(basis|draco)/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] }
  ]
}
```
Immutable caching requires **versioned file names** (`static-a.v1.glb`). Bump the version in the name whenever the file changes.

Done when:
- `vite build && vite preview` shows the site with the same visuals as before. Compare to `audit/stills/before/`.
- Items 1, 2 and 3 pass in a re-run of the checklist, and every old API route and env var works.
- FPS is no worse than baseline.

---

## Phase 2: Loading, gating, per-frame hygiene, quick wins (items 21, 22, 23, 25; F4, F10 to F12) (about 1 day)

Goal: no stalls on the first scroll, no false "low tier" demotion, no per-frame garbage. This phase is independent of baking, so ship it first.

2.1 **Real loading gate** (items 21, 22). The preloader is a fixed 1.8 s GSAP timeline (`Preloader.tsx:21-31`). Replace it with a gate on actual readiness:
```tsx
// inside <Canvas>
function ReadyGate() {
  const { gl, scene, camera } = useThree()
  const { active } = useProgress()
  useEffect(() => {
    if (active) return
    let live = true
    gl.compileAsync(scene, camera).then(() => {
      if (live) useScene.getState().set({ ready: true })
    })
    return () => { live = false }
  }, [active, gl, scene, camera])
  return null
}
```
The preloader exit waits for `ready === true`, plus a minimum display of about 600 ms so it does not flash, plus a maximum of 8 s after which it reveals anyway so a slow network cannot trap visitors. Preload everything the first view needs, including `/media/profile.webp` (`useTexture.preload`).

2.2 **Stop the false demotion** (F4, item 23, interim). In `utils/lowEnd.ts:127-157` start frame sampling only after `ready` plus 1500 ms, and require two bad windows in a row before downgrading. Permit upgrades. This whole system is replaced in Phase 4 by `PerformanceMonitor`, but fix it now because it is the cause of the Intel/Edge "lite" look.

2.3 **GPU selection.** Code cannot force the discrete GPU on Windows. Do these things:
- Document in the README: Windows Settings > System > Display > Graphics > add `msedge.exe` (and every browser you use) > High performance.
- In dev and `?perf` mode, log the `WEBGL_debug_renderer_info` renderer string at startup so you always know which GPU a test ran on.

2.4 **Hunt the 200 ms stall.** In Chrome DevTools, Performance tab, record a full scroll, then find the longest task. Suspects from the report: the terminal canvas texture re-upload at the Skills stop (`textures.ts:180, 217`), and a late shader variant. Fixes:
- Terminal texture: redraw the canvas only when the text changes, throttle to 30 fps, set `texture.needsUpdate` only on change, and never resize the canvas after creation.
- Late shader variants: confirmed gone once `compileAsync` gates the reveal (2.1). Check the profile again afterwards.

2.5 **No allocation in `useFrame`** (item 25). `objects.tsx:190-191` builds a command string and a new array of objects every frame while Skills is active. Compute `command` and `output` once when `r.flag` changes, store them on `run.current`, and only read in the frame loop. Repeat the audit for every `useFrame` in the project and list each finding in `CHANGELOG-V2.md`.

2.6 **Interim quick wins.** Only do these if Phases 3 and 4 will take more than about a week. They are deleted when Phase 4 lands. Use the snippets from `DIAGNOSTIC_REPORT.md`:
- F2: rest AA on the medium tier.
- F5: shadow map rendered once, not every moving frame.
- F6: drop transmission on `ABXY_Button`.
- F9: `high` tier dpr `Math.min(deviceDpr(), 2)`.

2.7 **Cleanup** (F10 to F12):
- Delete the unused heavy files: `keyboard-hero-4k*.png`, `laptop-stand-hero-3200*.png`, `polaroid/photo.png` (about 41 MB in `/public`).
- Delete dead code: `woodTexture`, `keyboardTexture`, `gameCoverTexture` (`textures.ts:37, 228, 252`).
- Strip the unused embedded photo from `polaroid.glb` (168 KB).
- Set `anisotropy = 8` on the photo texture (`objects.tsx:400`) and on GLB maps.

Done when:
- The reveal happens only after `ready`.
- No false demotion on Iris Xe.
- The 200 ms stall is explained and gone, or logged as open.
- Zero allocations in `useFrame`.
- `/public` is clean.

---

## Phase 3: Blender asset pipeline (items 5 to 10; F1, F3, F7, F8) (2 to 4 days)

Goal: a handful of small, clean, unlit-ready GLBs plus baked atlases. This is the phase that makes the site look and run like Bruno Simon's.

### 3.0 Target scene layout

| Output | Contents | Material | Atlas |
|---|---|---|---|
| `static-a.v1.glb` | desk, wall/floor, monitor body + stand, laptop + stand | `BAKED_A` | 2048² |
| `static-b.v1.glb` | keyboard, headphones, pen stand, tablet pad, stylus | `BAKED_B` | 2048² |
| `controller.v1.glb` | controller (separate: it moves or is a hero) | `BAKED_C` | 1024² to 2048² |
| `mouse.v1.glb` | mouse (separate, moving part) | `BAKED_D` | 1024² |
| `polaroid.v1.glb` | polaroid card + stand (animated) | `BAKED_E` | 512² to 1024² |
| `screens.v1.glb` | `Screen_Monitor`, `Screen_Laptop`, `Screen_Tablet` | none (shader/texture at runtime) | none |

This gives 2 static desk meshes (item 5: 1 to 3), separate screens and moving parts (item 10), and about 12 to 15 draw calls total.

### 3.1 PILOT FIRST (do not skip)

Take **only the desk + monitor**, run steps 3.2 to 3.6 and 3.8 on them in the dark theme, load them in the app with a `MeshBasicMaterial`, and compare against the current look in the same camera pose. **Get the user's sign-off** on the look before baking everything. If it looks flat, adjust the bake (3.5) before scaling up.

### 3.2 Prepare the scene

1. Import every original GLB into one `.blend`. Arrange the desk. Apply all transforms (`Ctrl+A > All Transforms`).
2. Make two collections: `HIGH` (the current detailed models, hidden from render at the end) and `LOW` (the new optimised proxies).
3. **Build LOW from HIGH** (do not delete detail, project it):
   - Remove faces nobody sees: bottoms, insides, the `Back_Label_Note` (15.9k tris on the controller), anything under the pad or the desk.
   - Replace **sub-pixel geometry** with texture. The 78 `Vent_*` meshes, the dot grille, the ribbed stand base and keycap gaps are removed from LOW. Their look comes from baking HIGH onto LOW (3.5), which is the only reliable way to remove moiré, because textures are mip-filtered and polygons are not.
   - Replace the keyboard `Knob_logo` (22k tris) with a flat disc.
   - Decimate the stylus (13.7k) to about 1.5k, the controller body (42.5k) to about 20k.
4. Triangle targets, adjusted for how close the camera gets:

| Object | Target tris |
|---|---|
| Controller (hero close-up) | ≤ 25k |
| Keyboard | ≤ 12k |
| Laptop + stand | ≤ 12k |
| Monitor + stand | ≤ 8k |
| Headphones | ≤ 10k |
| Mouse | ≤ 5k |
| Tablet pad, pen stand, desk, stylus, polaroid | ≤ 3k each |
| **Total** | **≤ 150k** (hard cap 300k) |

5. **Bevel** every hard edge slightly (Bevel modifier, width 0.3 to 1 mm in scene scale, 2 segments, angle limit 30°). A hard 90° edge is a one-pixel step in the silhouette and the main source of shimmering outlines in motion. Use Shade Auto Smooth at 30°.
6. **Screens**: model each screen as its own plane or thin box named `Screen_Monitor`, `Screen_Laptop`, `Screen_Tablet`. Give each a UV that fills the **full 0 to 1 square**, unrotated, aspect-correct, so any 16:9 image maps onto it.
7. **Back-face culling** (F8): in each LOW material, tick Settings > Backface Culling. Thin single-sided parts (labels, tape) must be given real thickness or flipped normals checked. Do not blindly apply `FrontSide` in code.
8. Name every object and material deliberately (`BAKED_A`, `Screen_Monitor`, etc.). Code will look these up.

### 3.3 UV unwrap for the atlas

- One **new** UV map per atlas group, named `Atlas`. Delete all other UV maps from LOW objects (the exporter writes the first UV map as `TEXCOORD_0`, and the baked atlas must be that one).
- Smart UV Project, angle limit 66°, **island margin ≥ 0.004** (about 8 px at 2048, to survive mip-mapping). Use 0.006 if 1K mips show bleed.
- Join all objects of one atlas group into one object first (`Ctrl+J`), then unwrap, then pack (UV > Pack Islands).
- Allocate texel density by camera proximity: bigger islands for what the camera frames close (keyboard, monitor bezel, controller), smaller for the desk underside and the wall.

### 3.4 Lighting rigs, one per theme

Build two light setups in separate collections: `LIGHTS_DARK` and `LIGHTS_LIGHT`, mirroring the current runtime lights (key light, fill, the light bar spot, the monitor glow, world colour). Make the screens **emissive** during the bake (set emission strength to match the on-screen brightness) so their glow spills onto the keyboard and desk. That spill is currently produced by the `RectAreaLight`, and baking it in is what lets you delete that light.

### 3.5 Bake settings (Cycles)

- Device GPU, **512 samples with denoise**, image 2048² (and a separate 1024² pass for mobile).
- Bake type: **Combined** with Diffuse (Direct, Indirect, Color) + Emit. Start with Glossy **off**. Baked specular is fixed to one viewpoint and looks wrong when the camera moves, so only enable it for a few hero glossy parts (controller shell, monitor bezel) if a test shows it helps.
- Use **Selected to Active** to bake from `HIGH` onto the `LOW` atlas object. Set cage extrusion about 0.02 to 0.05 and max ray distance as needed, so the vents, grille, ribs and keycap detail are captured.
- Margin 16 px, extend.
- Output: sRGB, 8-bit PNG named `static-a.dark.2048.png`, and so on.
- **Contact shadows, ambient occlusion, and the light-bar glow on the desk are all included**, because they are part of the Combined bake. There is no runtime shadow map afterwards.
- Do the full bake once per theme: `*.dark.*` and `*.light.*`.

Optional automation, adjust names before using:
```python
import bpy
def bake(obj_name, image_path, size=2048):
    obj = bpy.data.objects[obj_name]
    img = bpy.data.images.new(obj_name, size, size)
    mat = obj.active_material; nodes = mat.node_tree.nodes
    n = nodes.new('ShaderNodeTexImage'); n.image = img; nodes.active = n
    bpy.context.scene.cycles.samples = 512
    bpy.ops.object.bake(type='COMBINED', margin=16, use_selected_to_active=True)
    img.filepath_raw = image_path; img.file_format = 'PNG'; img.save()
```
Toggle the `LIGHTS_*` collections and the world colour between runs.

### 3.6 Export

For the export, wire the **dark** atlas into the Base Color of each baked material, so the exporter writes the UVs. The runtime swaps in the right theme's atlas, so this embedded texture is only a placeholder.

glTF Binary, +Y Up, Apply Modifiers on, no cameras, no lights, UVs on, vertex colours off, materials "Export". Compression is done in step 3.7, not in Blender.

### 3.7 Optimise and compress (items 7, 8, 9)

Needs KTX-Software (`toktx`) on PATH. **Ask before installing it.**
```bash
# geometry + dedupe (keep Screen_* nodes separate: do not `join` across them)
npx @gltf-transform/cli optimize static-a.glb static-a.opt.glb --compress false --texture-compress false
# textures to KTX2 (UASTC for smooth baked gradients; check `--help` for the exact flags of your version)
npx @gltf-transform/cli uastc static-a.opt.glb static-a.ktx.glb --level 2 --zstd 18
# geometry to Draco (decoder already self-hosted)
npx @gltf-transform/cli draco static-a.ktx.glb public/models/v2/static-a.v1.glb
```
Standalone theme atlases and project screenshots (not embedded in a GLB) are converted with KTX-Software directly. Check `toktx --help` or `ktx create --help` for your installed version:
```bash
toktx --t2 --encode uastc --uastc_quality 2 --zcmp 18 --genmipmap \
      --assign_oetf srgb --assign_primaries bt709 out.ktx2 in.png
```
Naming: `static-a.dark.2048.ktx2`, `static-a.dark.1024.ktx2`, `static-a.light.2048.ktx2`, and so on. ETC1S is smaller than UASTC but can band on smooth lighting gradients. Test it on the pilot, and keep UASTC if banding shows.

Budget: each GLB is geometry only, so under 300 KB. Each 2048 KTX2 atlas is about 1 to 3 MB. Keep the first-load total (JS + models + the active theme's atlases) under about 8 to 10 MB. Preload the other theme at idle time.

### 3.8 Verify assets

- Run `npm run check:assets`. Every GLB ≤ 3 MB, every texture ≤ 2048, total triangles ≤ 300k, no PBR extensions (clearcoat, sheen, anisotropy, transmission) left in any file.
- `npx @gltf-transform/cli inspect` each GLB: draw-call-relevant counts are **meshes ≤ 12 and materials ≤ 6 across the whole scene**.

Done when:
- The pilot is approved, then every object is baked for both themes.
- Items 5, 7, 8, 9 and 10 pass.
- All F3, F7 and F8 triangle and geometry findings are resolved.

---

## Phase 4: Baked renderer (items 6, 8, 11 to 15, 23; F1, F2, F5, F6, F9) (about 1 day)

Goal: zero lights, zero shadows, `MeshBasicMaterial` everywhere, clean AA.

4.1 **Delete** (do not disable) the real-time lighting stack: ambient, directional, `RectAreaLight` (`objects.tsx:98`) and its uniforms lib, `SpotLight` (`objects.tsx:105-120`), both point lights (`Scene.tsx:422`, `objects.tsx:223`), the `Environment` and `Lightformer` (`Scene.tsx:406`), the `shadows` prop on `<Canvas>` (`Scene.tsx:456`), all `castShadow` and `receiveShadow` (`models.tsx:620-621`, `objects.tsx:452`), the per-tier shadow-map sizes, and the transmission stopgap. The interim fixes from Phase 2.6 go away with them.

4.2 **Canvas**:
```tsx
<Canvas
  frameloop="demand"
  dpr={dpr}                                   // from the store, managed by PerformanceMonitor
  camera={{ fov: 35, near: 0.1, far: 50 }}
  gl={{
    antialias: true,
    powerPreference: 'high-performance',
    toneMapping: THREE.NoToneMapping,         // the tone look is baked in Blender
    stencil: false,
  }}
  onCreated={({ gl }) => {
    ktx2.detectSupport(gl)
    gl.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault())
    gl.domElement.addEventListener('webglcontextrestored', () => gl.info.reset())
  }}
>
```
`outputColorSpace` stays `SRGBColorSpace` (the default).

4.3 **KTX2 + baked-model loader**:
```tsx
// src/scene/baked.ts
import * as THREE from 'three'
import { useGLTF, useKTX2 } from '@react-three/drei'
import { KTX2Loader } from 'three-stdlib'   // or three/examples/jsm/loaders/KTX2Loader.js
// copy node_modules/three/examples/jsm/libs/basis/* to public/basis/ (project-local copy step)
export const ktx2 = new KTX2Loader().setTranscoderPath('/basis/')
const extend = (l: any) => l.setKTX2Loader(ktx2)

export function useBaked(url: string, atlases: Record<string, THREE.Texture>) {
  const gltf = useGLTF(url, '/draco/', true, extend)
  useMemo(() => {
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const old = m.material as THREE.MeshStandardMaterial
      const map = atlases[old.name] ?? old.map ?? null
      if (map) { map.anisotropy = 8; map.colorSpace = THREE.SRGBColorSpace }
      m.material = new THREE.MeshBasicMaterial({ map, toneMapped: false })
      m.castShadow = m.receiveShadow = false
      m.matrixAutoUpdate = false; m.updateMatrix()   // static parts never move
      old.dispose()
    })
  }, [gltf, atlases])
  return gltf
}
```
Notes:
- Atlases come from `useKTX2(urlForTheme)` and are chosen by `useScene().theme` and `useScene().tier` (2048 on high, 1024 otherwise).
- **Theme swap**: change `material.map` and call `invalidate()`. Hide the pop with a 150 ms HTML overlay fade. Preload the inactive theme during idle time (`requestIdleCallback`).
- Anisotropy: use `Math.min(8, gl.capabilities.getMaxAnisotropy())`. Mipmaps stay on (default for KTX2 with baked mips).

4.4 **Anti-aliasing** (item 15, F2): no `EffectComposer`. With flat baked shading there is no specular for MSAA to fight, so native 4× MSAA plus beveled edges, mipmapped textures and a supersampled dpr should be clean.
- Do the check: grab stills in motion and at rest, with `RestAntialias` (`Scene.tsx:245-401`) on and off. If there is no visible difference, **delete the custom 32-sample accumulation** (about 150 lines of risk). If rest frames are clearly cleaner, keep it but enable it on every tier except `low` (it is cheap now), and keep the `RestAntialias` code isolated.
- If you ever add bloom for the light bar, use `<EffectComposer multisampling={4}>` so MSAA is not lost.

4.5 **Pixel ratio and adaptive quality** (item 23, F9). With a ~3 ms frame, rendering **above** device ratio is affordable and acts as supersampling:
```tsx
const maxDpr = tier === 'high' ? 2 : tier === 'mid' ? 1.5 : 1
<PerformanceMonitor
  flipflops={3}
  onDecline={() => useScene.getState().set({ dpr: Math.max(1, useScene.getState().dpr - 0.25) })}
  onIncline={() => useScene.getState().set({ dpr: Math.min(maxDpr, useScene.getState().dpr + 0.25) })}
  onFallback={() => useScene.getState().set({ dpr: 1 })}
/>
```
Mount it only when `ready` is true. Delete the old tier system in `utils/lowEnd.ts`. Tiers now only choose the **atlas size and the dpr cap**. Avoid non-integer downsampling softness: prefer `dpr` values of 1, 1.5, 2.

4.6 **Moving parts**: the controller, mouse and polaroid have their own atlases. Fake their contact shadow with a baked radial-gradient plane under them (`MeshBasicMaterial`, `transparent`, `depthWrite={false}`), moved with the object. No shadow map.

4.7 **Delete** the now-unused `RectAreaLightUniformsLib`, `Lightformer` and shadow-related helpers, and remove `three-stdlib` or drei imports that are no longer used.

Done when (production build):
- `renderer.info.render.calls ≤ 30` and `triangles ≤ 300k` per frame.
- Scene census: 0 lights, 0 shadow casters, only `MeshBasicMaterial` and the screen shader.
- GPU ms per frame meets section 1 on both GPUs.
- Stills in motion show no moiré and no stair-stepped edges.
- Items 6, 8, 11 to 15 and 23 pass.

---

## Phase 5: Scroll and camera (items 2, 16, 17) (about half a day)

Goal: the five required shots plus the existing ones, driven by ScrollTrigger, with damped movement.

5.1 Stops (extend `POSES` at `Scene.tsx:45-75`):

| Stop | Subject | Section content |
|---|---|---|
| `desk` | wide desk (hero) | intro |
| `about` | polaroid | about me |
| `skills` | laptop terminal | skills |
| `keyboard` | keyboard close-up (**new**) | tools and workflow |
| `work` | monitor | projects (Phase 6) |
| `play` | controller (+ headphones) (**new**) | hobbies and gaming |
| `contact` | pen stand, then pull back (**new** framing) | contact |

Remap the section content to whatever the portfolio actually contains, but the required framings are: **wide desk, keyboard, monitor, controller, pen stand**.

5.2 Pose data:
```ts
export const POSES: Record<Stop, { pos: [number, number, number]; target: [number, number, number]; fov?: number }> = {
  desk:     { pos: [0, 1.6, 3.2], target: [0, 0.8, 0] },
  // ...fill the rest by flying the camera in debug mode (below)
}
```
Add a dev-only `?debug` mode: free `OrbitControls`, plus a keypress that logs the current `pos` and `target` as JSON, so poses are captured by eye instead of guessed.

5.3 Portrait/tablet framing: scale pose distance by aspect ratio (`dist *= Math.max(1, 1.2 / aspect)`), or widen `fov` on narrow screens, so the monitor and controller are not cropped.

5.4 Keep the damping exactly as it is (`easing.damp3` on position and target, `Scene.tsx:186-189`), with smootherstep between stops. **Never** assign scroll progress straight to the camera.

5.5 `prefers-reduced-motion`: cut between poses instantly (no damping, no Lenis). This is already handled via the `low` path today, so make sure it survives the tier rewrite (see Phase 7).

5.6 Each section is a `<section data-stop="…">` in the HTML. `ScrollTrigger` (Phase 1) updates `stop` in the store. The camera reads `scrollRef.progress` and the stop anchors every frame.

Done when: scrolling top to bottom visits all seven framings smoothly at 60 fps, and item 16 passes.

---

## Phase 6: Projects on the monitor (items 18, 19, 20) (about 1 day)

Goal: each project is shown on the monitor screen with a smooth crossfade, with its text as real HTML.

6.1 **Project data**:
```ts
export const projects = [
  { id: 'coms', title: '…', blurb: '…', links: [{ label: 'Live', href: '…' }], shot: '/models/v2/shots/coms' },
  // one entry per project
]
```
Screenshots: capture each project at 1600×900 with Playwright into `assets-src/shots/*.png`, then convert to KTX2 with sRGB (`toktx`, see 3.7) as `…/coms.2048.ktx2` and `…/coms.1024.ktx2`. Use 16:9 images that match the `Screen_Monitor` UV.

6.2 **Crossfade shader** on `Screen_Monitor`:
```tsx
const frag = /* glsl */`
  uniform sampler2D uA; uniform sampler2D uB; uniform float uFade;
  varying vec2 vUv;
  void main() {
    vec4 c = mix(texture2D(uA, vUv), texture2D(uB, vUv), smoothstep(0.0, 1.0, uFade));
    gl_FragColor = c;
    #include <colorspace_fragment>
  }`
const vert = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`

<shaderMaterial
  ref={mat} vertexShader={vert} fragmentShader={frag}
  toneMapped={false}                       // item 19
  uniforms={{ uA: { value: texA }, uB: { value: texB }, uFade: { value: 0 } }}
/>
```
Make sure the KTX2 textures use `colorSpace = SRGBColorSpace` and `flipY = false`.

Fade driver (no allocation):
```tsx
useFrame((_, dt) => {
  const u = mat.current.uniforms
  if (target.current === u.uFade.value) return
  easing.damp(u.uFade, 'value', target.current, 0.25, dt)
  if (Math.abs(u.uFade.value - target.current) < 0.002) {
    u.uFade.value = target.current
    if (target.current === 1) { u.uA.value = u.uB.value; u.uFade.value = 0; target.current = 0 }
  }
  invalidate()
})
```
On a project change: set `uB` to the new texture, then `target.current = 1`.

6.3 **Scrolling the projects section**: make `#work` taller (about `N × 60vh`, or pin it with ScrollTrigger). Each project gets a trigger that sets `useScene.project = i`. A subscription on `project` swaps `uB` and starts the fade.

6.4 **HTML overlay** (item 20): project titles, descriptions and links stay real HTML (`panels.tsx:217-240`), positioned beside the monitor and synced to `project`. Do not use drei `Text`, `Text3D` or troika.

6.5 Preload the first project's texture before reveal, then the rest at idle time. On mobile use the 1024 variants.

6.6 Videos are not used (a decode and upload cost for little gain). If you add one later, use `VideoTexture`, mute and loop it, and pause it when its stop is not active (the hook in Phase 7.3).

Done when: scrolling through the projects crossfades the monitor smoothly with no hitch on the first transition (textures were preloaded), and items 18, 19 and 20 pass.

---

## Phase 7: Hitboxes, mobile, accessibility (items 24, 26, 27, 28) (about half a day)

7.1 **Interaction with simple hitboxes** (item 24). Objects get click-to-jump (click the monitor to go to Projects, the controller to Hobbies, and so on). Use simple invisible boxes, never the detail meshes:
```tsx
<mesh position={…} scale={…} onClick={() => scrollToStop('work')} onPointerOver={…}>
  <boxGeometry />
  <meshBasicMaterial visible={false} />   {/* if not hit, use colorWrite={false} depthWrite={false} */}
</mesh>
```
The canvas sits behind the page, so use `eventSource={document.documentElement}` and `eventPrefix="client"` on `<Canvas>`, and ignore events that start on UI: `if ((e.nativeEvent.target as HTMLElement).closest('a,button,[data-ui]')) return`. Verify that hover works with the invisible material.

7.2 **Mobile and tablet** (item 27):
- Detect with `matchMedia('(pointer: coarse)')`, `navigator.hardwareConcurrency`, `deviceMemory` where available.
- Coarse pointer or low memory: `maxDpr = 1.5`, atlases at **1024**, project **stills** (already the default), shorter intro.
- Keep the ≤ 30 draw-call budget. Baked scenes should now be fine on tablets.

7.3 **Off-screen video guard** (item 26): `useVideoVisibility(video, stop)` hook that pauses when `useScene.stop !== stop` or the tab is hidden (`visibilitychange`). No video is shipped today, so this is ready for the future.

7.4 **Reduced motion** (item 28): keep the existing behaviour. No Lenis, no camera damping (cut between poses), no looping animation, and no autoplay. Re-test after the tier rewrite, since this path used the old `low` tier.

7.5 **Robustness**:
- No WebGL, or context lost and not restored: show a static hero image plus the full HTML content.
- Keyboard navigation: sections reachable with Tab, visible focus, a "skip 3D" link at the top.
- `aria-hidden` on the canvas, with the real content in the DOM.

Done when: items 24, 26, 27 and 28 pass, the site is usable on a tablet, and the no-WebGL fallback works.

---

## Phase 8: Verification and cleanup (about half a day)

8.1 Run the two audit prompts again (`DIAGNOSTIC_REPORT.md` and `STACK_AUDIT.md`) on the **production build**. Target: **28 of 28** and every budget in section 1 met.

8.2 Measure on all of these, using the baseline method from Phase 0:
- Chrome on the RTX 3050.
- Playwright Chromium on the Iris Xe (the worst case, and where the old "lite" demotion happened).
- Chrome with 4× CPU throttle.
- A real tablet if available.

Compare with `audit/baseline.json` and write the comparison table into `CHANGELOG-V2.md`.

8.3 Visual QA: stills at every stop, both themes, before and after (`audit/stills/after/`). Check the following in particular: no moiré on the monitor, stand and keyboard, no stair-stepped legs, contact shadows present under every object, theme swap without pop or flash, no visible seams on texture atlases.

8.4 Final cleanup:
- Remove the Next.js leftovers (`next.config.ts`, `.next/`, `app/`).
- Remove dead code and unused dependencies (`npx depcheck`).
- Confirm `npm run check:assets` passes in CI.
- Run Lighthouse as a sanity check (Performance and Accessibility).
- Keep the `legacy-workbench` tag for rollback.

Done when: the audit reports 28 of 28, all budgets pass, and the user has reviewed the stills.

---

## Risks and rollback

| Risk | Mitigation |
|---|---|
| Baked look differs from the photoreal look | Pilot first (3.1), user sign-off, optional Glossy for hero parts |
| Two themes double the bake work | Scripted bake (3.5), one rig per theme collection |
| Atlas texel density too low on close-ups | Allocate UV area by camera proximity; split into more atlases (up to the 1 to 3 mesh limit) |
| ETC1S banding on smooth lighting | Use UASTC, which the plan already defaults to |
| Names used in code vanish after merging | Rule 5; grep for every old name after each GLB change |
| `compileAsync` never resolves on some GPUs | 8 s maximum on the loading gate (2.1) |
| Vite migration breaks an API route or env var | Inventory first (Phase 1 table); test each route before moving on |
| Cannot reach the discrete GPU in some browsers | Baked scene is cheap enough for the iGPU; the README documents the Windows setting |

Rollback: `git checkout legacy-workbench`. Each phase is a separate commit, so any phase can be reverted on its own.

---

## Order and effort summary

| Phase | Closes items | Rough effort |
|---|---|---|
| 0 Baseline | tooling | 2 h |
| 1 Vite stack | 1, 2, 3 | 1 day |
| 2 Loading and hygiene | 21, 22, 23 (interim), 25 | 1 day |
| 3 Blender pipeline | 5, 6, 7, 8, 9, 10 | 2 to 4 days |
| 4 Baked renderer | 6, 8, 11 to 15, 23 | 1 day |
| 5 Scroll and camera | 2, 16, 17 | 0.5 day |
| 6 Monitor projects | 18, 19, 20 | 1 day |
| 7 Hitboxes, mobile, a11y | 24, 26, 27, 28 | 0.5 day |
| 8 Verification | all | 0.5 day |

If time is short, **Phases 0, 2 and 3 (pilot only) are the highest-value subset**. Phase 2 is cheap, and the Phase 3 pilot tells you early whether baking gives the look you want.
