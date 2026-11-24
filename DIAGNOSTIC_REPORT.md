# 3D Workbench Diagnostic Report

Audit date: 2026-11-24. No project files were changed apart from creating this report. The tools ran from a scratch folder: `@gltf-transform/cli@4.5.1` through `npx`, and `playwright-core` driving the installed Chrome and Playwright's cached Chromium. Nothing was installed globally or into the project.

## TL;DR

- **On your RTX 3050 in Chrome the site is not slow.** Scrolling held 58.4 fps, locked to vsync. The GPU spends **8.4 ms per frame**, so there is headroom at 60 Hz but not at 120/144 Hz.
- **Each frame is heavy for what's on screen:** 390 draw calls and **1.12 M triangles**. That covers a 375 k-triangle scene drawn twice (the camera pass plus a 2048² shadow pass), all PBR, with 6 real-time lights and a transmission pre-pass for one controller button.
- **The aliasing has three sources:**
  1. The 32-sample "rest AA" only runs on the `high` tier and only while the camera is still. In motion you get plain 4× MSAA.
  2. Thin repeated geometry (monitor dot grille, 78 vents, ribbed metal, key gaps) and glossy PBR specular create moiré and shimmer that MSAA cannot remove.
  3. Any browser running on the **Intel Iris Xe** drops to the `lite` tier: no rest AA, no shadows, jagged edges. This is what Playwright's Chromium picked, and very likely what Edge uses on your machine.
- Bruno Simon's folio avoids all three by **baking** lighting and shadows into textures, so there are no real-time lights or specular. It also uses **low-poly, merged meshes** and simple primitive physics shapes.

---

## 1. Renderer and scene setup

Source: `components/workbench/Scene.tsx`

| Setting | Value | Where | Verdict |
|---|---|---|---|
| `<Canvas>` | one canvas, fixed behind the page | `Scene.tsx:452` | OK |
| `antialias` | `true` (4× MSAA measured: `gl.SAMPLES = 4`) | `Scene.tsx:462` | OK, but only covers geometry edges in motion |
| `powerPreference` | `"high-performance"` | `Scene.tsx:462` | Set, but **Windows ignores it** (see §4: same code, two browsers, two GPUs) |
| `dpr` | high: `clamp(dpr, 1.5, 2)`; medium: `clamp(dpr, 1.25, 1.5)`; low: `1.25`. Capped at 2 ✔ | `Scene.tsx:203-207` | On your 1.25× screen, `high` renders at **1.5**. That is 44 % more pixels than the panel, and the browser then downsamples at a non-integer ratio |
| `toneMapping` | `ACESFilmicToneMapping`, exposure 1.0 / 1.05 | `Scene.tsx:464-465` | OK |
| `outputColorSpace` | default `srgb` (measured) | — | OK |
| Shadows | `PCFShadowMap`; **SpotLight 2048²** (high) / 1024² (medium) / off (low); directional casts only in the light theme (1024²) | `Scene.tsx:448, 456`, `objects.tsx:114-119`, `Scene.tsx:477-478` | **125 of 133 meshes cast and receive**, because `models.tsx:620-621` sets both on every mesh. The shadow map is redrawn on every frame in motion |
| Post-processing | **None.** No EffectComposer, no SMAA/FXAA | — | AA is MSAA in motion, plus the custom 32-sample jitter accumulation at rest (`Scene.tsx:245-401`) on the `high` tier only (`Scene.tsx:488`) |
| `frameloop` | `"demand"`, with `invalidate()` while the camera settles | `Scene.tsx:458, 192` | Good, idle GPU at rest |
| Lights | ambient, directional, **RectAreaLight** (monitor glow), **SpotLight** (light bar, shadows), 2 × PointLight, plus a 128 px Lightformer environment | `Scene.tsx:471-485, 422`, `objects.tsx:98, 105, 223` | All real-time, evaluated per pixel on 124 PBR materials |

## 2. Assets

### 2.1 Models (`gltf-transform inspect`)

All GLBs are small and Draco-compressed. **None exceed 5 MB, none have textures over 2048 px, and none have more than 50 materials.** Four models do have **more than 50 meshes**.

| Model | File size | Triangles | Meshes | Materials | Textures | Compression | Flags |
|---|---:|---:|---:|---:|---|---|---|
| `controller/kreo-surge-ultra.glb` | 434 KB | **109,778** | **57** ⚠ | 26 | — | Draco | 29 % of the scene's triangles. `Body.001` alone is 42.5 k; `Back_Label_Note` is 15.9 k for a label underneath. **`KHR_materials_transmission`** on `ABXY_Button` |
| `laptop/laptop-stand.glb` | 497 KB | 77,373 | **244** ⚠ | 14 | — | Draco | `KHR_materials_anisotropy` |
| `monitor/lenovo-monitor.glb` | 310 KB | 53,575 | **155** ⚠ | 22 | — | Draco | 78 separate `Vent_*` meshes |
| `headphones/headphones.glb` | 130 KB | 42,368 | 38 | 10 | — | Draco | sheen and clearcoat (physical material) |
| `keyboard/keyboard.glb` | 234 KB | 41,569 | **158** ⚠ | 10 | 1 × 512² PNG | Draco | `Knob_logo` is **22,084 tris**, more than half the keyboard |
| `oneplus-stylo-2.glb` | 30 KB | 13,748 | 6 | 4 | — | Draco | 13.7 k tris for a pen |
| `portronics-mouse.glb` | 57 KB | 12,852 | 13 | 6 | — | Draco | |
| `monitor/penstand.glb` | 51 KB | 10,848 | 28 | 11 | — | Draco | |
| `oneplus-pad-3.glb` | 42 KB | 7,088 | 15 | 9 | — | Draco | |
| `desk/desk.glb` | 21 KB | 4,104 | 8 | 3 | — | Draco | |
| `polaroid/polaroid.glb` | 175 KB | 1,010 | 5 | 5 | 1 × 1024² JPEG | Draco | Embedded photo is **downloaded and then thrown away** (`objects.tsx:386` drops it) |
| **Total** | **~2.0 MB** | **374,796** (measured in scene) | — | 127 unique at runtime | | | |

- **Compression:** Draco on everything. No meshopt and no KTX2, but there are almost no image textures, so KTX2 isn't needed.
- **Materials are all PBR with real-time lighting:** 110 `MeshStandardMaterial`, 14 `MeshPhysicalMaterial` (clearcoat, sheen, anisotropy, transmission), and 3 `MeshBasicMaterial` for the screens. **Nothing is baked.**
- **Back faces:** 118 of 127 materials are `doubleSided`. The Blender exporter wrote `doubleSided: true` on every material in every file, so back-face culling is off scene-wide, in both the camera and shadow passes.

### 2.2 Textures (runtime census)

| Texture | Size | Mipmaps | Anisotropy | colorSpace |
|---|---|---|---|---|
| Monitor wallpaper, tablet lock screen (`textures.ts:68`) | 1600×900 | ✔ | 8 | sRGB |
| Laptop terminal (`textures.ts:136`) | 1280×800 | ✔ | 8 | sRGB |
| Polaroid back / caption (`textures.ts:340, 355`) | 704×856, 512×128 | ✔ | 8 | sRGB |
| `/media/profile.webp` photo (`objects.tsx:394-408`) | 683×1024 | ✔ | **1** | sRGB |
| Keyboard `Knob_logo_baked` (in GLB) | 512² | ✔ | **1** | sRGB |

Textures are not a problem. The only gaps are anisotropy 1 on two textures seen at grazing angles.

**Unused heavy files in `/public`.** Visitors never download these, but they are deployed: `keyboard-hero-4k*.png` (14.2 MB + 13.9 MB), `laptop-stand-hero-3200*.png` (5.9 MB + 5.4 MB), `polaroid/photo.png` (1.6 MB).

## 3. Draw calls and per-frame work

- **Merging is already done at runtime.** `mergeStatic` in `models.tsx:561-588` merges static parts per material, so ~830 GLB meshes become **133 scene meshes**. Instancing wouldn't add much on top of that. The real overhead is **material count (127)**, which caps how far merging can go.
- **The main pass makes 198 calls for 133 meshes.** The extra calls come from the **transmission pre-pass**: one transmissive material makes three.js redraw the opaque scene into a separate target every frame. Transparent double-sided materials (the polaroid stand) are also drawn twice.
- **The shadow pass adds ~190 calls and ~560 k triangles** on every frame the camera moves (`Scene.tsx:316` forces `shadowMap.autoUpdate = true` on any movement), even though the lights and almost every object are static.
- **`useFrame` loops:** the camera rig (`Scene.tsx:125`), laptop terminal (`objects.tsx:170`), polaroid (`objects.tsx:426`) and rest AA (`Scene.tsx:392`). All are light, reuse scratch vectors and allocate nothing per frame. The polaroid loop sets `opacity`/`visible` on three stand meshes every frame (`objects.tsx:441`), which is cheap.
- **Objects created per render:** none found. Textures and materials are memoised.
- **Transparent materials:** three, all on the polaroid stand (`objects.tsx:487-494`).
- **Physics:** none in the project (no rapier, cannon or ammo), so collider cost doesn't apply.

## 4. Runtime measurement

Setup: `next dev` (dev mode, so load times are pessimistic), headed browser, 1536×864 CSS viewport at devicePixelRatio 1.25 to match a 1920×1080 laptop at 125 %. The page was scrolled top to bottom with wheel events for ~10 s. Draw calls and triangles were counted by wrapping `drawElements`/`drawArrays`, summed over every `render()` in each frame. GPU cost was measured by 40 back-to-back `renderer.render()` calls synced with `readPixels`, at the Contact (whole-desk) pose.

| | **Chrome (installed)** | **Playwright Chromium** |
|---|---|---|
| `WEBGL_debug_renderer_info` | `ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 4GB Laptop GPU Direct3D11)` | `ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)` |
| Why | `chrome.exe` has a Windows **GpuPreference=2 (High performance)** entry in `HKCU\Software\Microsoft\DirectX\UserGpuPreferences` | No entry, so Windows gives it the iGPU. **Edge has no entry either.** |
| Perf tier picked | `full` (high) | **`lite` (low)**: Intel should map to `medium`, so the runtime frame monitor most likely downgraded it during load |
| Pixel ratio / drawing buffer | 1.5 → 2281×1296 | 1.25 → 1901×1080 |
| `renderer.info.memory` | 138 geometries, 19 textures, 33 programs | same |
| One full frame (all passes) | **390 calls, 1,122,879 triangles** | 266 calls max, 749,592 triangles max (no shadows) |
| Scroll: average FPS | **58.4** (vsync-locked) | **54.6** |
| Scroll: p50 / p95 / p99 frame | 16.7 / 16.8 / 16.9 ms | 16.7 / **33.3** / **50.0** ms |
| Frames > 33 ms | 2 (worst 200 ms) | **21** (worst 100 ms) |
| GPU cost per frame, as shipped | **8.38 ms** | **10.94 ms** |
| at pixel ratio 1 | 4.82 ms (fill-rate bound) | 9.47 ms |
| without redrawing the shadow map | 6.83 ms (−1.55) | n/a (no shadows on lite) |
| with transmission off | 7.58 ms (−0.80) | 9.45 ms (−1.49) |
| Console errors / warnings | **none** | **none** |

Note: `Scene.tsx:31` filters out the `THREE.Clock` deprecation warning on purpose.

**What the screenshots show.** At rest on the RTX, the 32-sample accumulation gives a clean image. On the Iris Xe (lite tier) the same frame has moiré on the monitor base's dot grille and the ribbed stand, stair-stepped monitor legs, and no contact shadows, so objects float. On the high tier, motion looks like the lite frame, because rest AA stops whenever the camera moves.

The 200 ms stall during the RTX scroll was not attributed. Record it in the DevTools Performance panel; likely suspects are the terminal texture re-upload at the Skills stop (`textures.ts:180, 217`) or a late shader variant.

---

## 5. Findings, ranked by impact

| # | Impact | Finding | Location |
|---|---|---|---|
| 1 | **High** | Lighting is fully real-time PBR: 124 lit materials, 6 lights including RectAreaLight and SpotLight, clearcoat/sheen/anisotropy. This drives fill-rate cost (pixel ratio 1 halves GPU time) and causes specular shimmer that MSAA can't fix | `Scene.tsx:471-485`, `objects.tsx:98-120, 223`, every GLB material |
| 2 | **High** | Anti-aliasing is only good when the camera is still, and only on the `high` tier. In motion, and always on `medium`/`low`, you get bare MSAA, which doesn't touch moiré or specular aliasing | `Scene.tsx:488`, `Scene.tsx:309-318` |
| 3 | **High** | Sub-pixel repeated geometry (78 monitor vents, dot grille, ribbed stand base, keycap gaps) causes moiré at normal viewing distances | `lenovo-monitor.glb`, `laptop-stand.glb`, `keyboard.glb` |
| 4 | **High** | Non-Chrome browsers and Playwright run on the Iris Xe; the frame monitor then demotes to `lite` (no shadows, no rest AA, native scroll, camera snaps) | Windows GPU preference; `utils/lowEnd.ts:142-150` |
| 5 | **Medium** | Shadow map redrawn every moving frame for a static scene; 125 meshes cast. Measured cost 1.55 ms/frame | `Scene.tsx:316`, `models.tsx:620-621` |
| 6 | **Medium** | `KHR_materials_transmission` on one controller button adds a full opaque-scene pre-pass every frame. Measured 0.8 ms (RTX) / 1.5 ms (Iris Xe) | `kreo-surge-ultra.glb` → `ABXY_Button` |
| 7 | **Medium** | Wasted triangles: controller body 42.5 k, hidden back label 15.9 k, keyboard knob logo 22 k, stylus 13.7 k. About 100 k of 375 k could go with no visible change | GLBs listed |
| 8 | **Medium** | Every material is `doubleSided`, so there is no back-face culling in either pass | All GLBs (Blender export) |
| 9 | **Medium** | `high` tier pixel ratio is 1.5 on a 1.25 screen: 44 % more pixels, then a non-integer browser downsample (softness plus shimmer). GPU time is fill-bound (8.4 → 4.8 ms at 1.0) | `Scene.tsx:204` |
| 10 | **Low** | Photo and knob textures keep anisotropy 1 | `objects.tsx:399-406`, `keyboard.glb` |
| 11 | **Low** | Polaroid GLB ships a 168 KB JPEG that is dropped at runtime | `polaroid.glb`, `objects.tsx:386` |
| 12 | **Low** | ~41 MB of unused 4K/3200 px PNGs deployed from `/public` | `public/keyboard`, `public/laptop`, `public/polaroid` |

## 6. Fixes

### F1 (High): Bake lighting and use cheap materials
This is the change that makes the site look and run like Bruno's. In Blender, per model or for the whole desk set:
1. Keep your current lights. Bake **Combined** (or Diffuse + AO) into one lightmap per model or atlas, at 1024–2048 px.
2. Export with the lightmap on `TEXCOORD_1`, or bake straight into base colour.
3. In three, swap to unlit or Lambert materials:

```ts
// models.tsx, inside useGlb() traverse: replace lit PBR with a baked look
const baked = new THREE.MeshBasicMaterial({ map: bakedTexture }); // bakedTexture.flipY = false; colorSpace = SRGBColorSpace
mesh.material = baked;
```

Keep `MeshStandardMaterial` only for the few glossy hero surfaces (screens' glass, the controller shell), and drop the RectAreaLight and point lights: their light is now in the bake. Compress the bakes as KTX2:

```bash
npx @gltf-transform/cli uastc desk.glb desk.glb --level 2 && npx @gltf-transform/cli draco desk.glb desk.glb
```

### F2 (High): Rest AA on the medium tier too
It costs nothing in motion and runs ~32 frames once at rest (≈0.35 s on the Iris Xe).

```tsx
// Scene.tsx:488
{tier !== "low" && !DEV_NO_REST_AA && <RestAntialias light={light} />}
```

For motion, a cheap edge filter will help. This needs the `postprocessing` package, so **ask before installing**:

```tsx
// npm i postprocessing @react-three/postprocessing   (not done; needs your OK)
<EffectComposer multisampling={4}><SMAA /></EffectComposer>
```

### F3 (High): Remove sub-pixel geometry
In Blender, delete the 78 `Vent_*` objects and the grille dots, and paint them into a normal map plus the baked texture (a 512² tile is enough). Same for the ribbed stand base. Geometry thinner than a pixel at the normal camera distance always shimmers; texture mipmaps filter it, polygons don't.

### F4 (High): Get every browser onto the RTX, and stop the false demotion
- **Windows:** Settings → System → Display → Graphics → add `msedge.exe` (and any other browser) → **High performance**. Chrome already has this. Confirm in `chrome://gpu` or `edge://gpu` under *GL_RENDERER*.
- **Frame monitor:** don't sample while models load and shaders compile. Start it after `Warmup`'s `compileAsync` resolves, or require two bad windows in a row:

```ts
// utils/lowEnd.ts:142: begin judging only once the scene is up
if (frames.length >= 90 && now - started > 2000 && document.documentElement.dataset.sceneReady) {
```

Set the flag in `Scene.tsx:221`:

```ts
gl.compileAsync(scene, camera).then(() => { document.documentElement.dataset.sceneReady = "1"; live && invalidate(); });
```

### F5 (Medium): Render shadows once, not every moving frame
Saves 1.55 ms/frame. Lights and objects are static; only the polaroid card moves, and it already calls `markSceneDirty()`.

```ts
// Scene.tsx, in RestAntialiasRenderer.frame(), replace line 316
//   gl.shadowMap.autoUpdate = true;
// with: redraw shadows only when the scene (not the camera) changed
gl.shadowMap.autoUpdate = false;
if (this.version !== sceneVersion() || this.count === 0) gl.shadowMap.needsUpdate = true;
```

Set the version comparison *before* `this.version = sceneVersion()` on line 313, and add `onCreated={({gl}) => { gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true; }}` for the medium tier, which has no `RestAntialias`. Also stop small props from casting: pass `shadows={false}` to `GlbModel` for the stylus, mouse, pen stand and tablet (`objects.tsx:294-367`). Once F1 is done, delete the shadow map entirely and bake contact shadows.

### F6 (Medium): Drop transmission
Saves 0.8–1.5 ms/frame. Best fix: in Blender, set *Transmission Weight = 0* on `ABXY_Button` and re-export. Runtime stopgap:

```ts
// models.tsx, useGlb() traverse
const mat = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
if (mat.transmission) { mat.transmission = 0; mat.transparent = true; mat.opacity = 0.85; }
```

### F7 (Medium): Cut ~100 k triangles
In Blender: Decimate (Collapse 0.3–0.5) on controller `Body.001`, delete `Back_Label_Note` (it's under the pad and never seen), replace `Knob_logo` (22 k) with a flat disc carrying the existing `Knob_logo_baked` texture, and decimate the stylus to ~2 k. Or try it automatically:

```bash
npx @gltf-transform/cli simplify public/controller/kreo-surge-ultra.glb out.glb --ratio 0.4 --error 0.001
npx @gltf-transform/cli draco out.glb public/controller/kreo-surge-ultra.glb
```

### F8 (Medium): Back-face culling
In Blender, tick *Material → Settings → Backface Culling* before export. Runtime equivalent:

```ts
// models.tsx, useGlb() traverse; check thin single-plane parts (tape, labels) afterwards
mat.side = THREE.FrontSide;
```

### F9 (Medium): Pixel ratio
Render at the device ratio and let rest AA supply the extra sharpness:

```ts
// Scene.tsx:204
high: Math.min(deviceDpr(), 2),
```

On your screen this is 1.25: ≈30 % less GPU time and no non-integer downsample.

### F10–F12 (Low)
```ts
// objects.tsx:400: sharper photo at an angle
t.anisotropy = 8;
```
```bash
# polaroid.glb: strip the unused embedded photo (re-export from Blender without Polaroid_Card/Photo instead, if easier)
npx @gltf-transform/cli prune public/polaroid/polaroid.glb public/polaroid/polaroid.glb
```
For the unused PNGs, move them out of `/public`, or add them to `.vercelignore`.

## 7. How Bruno Simon's folio is built, and where yours differs

Based on his open-source [folio-2019](https://github.com/brunosimon/folio-2019) and talks. His later versions follow the same principles.

| Technique | Bruno's folio | Your workbench |
|---|---|---|
| **Lighting** | Baked. Matcap or baked textures, no real-time lights doing the shading | 6 real-time lights, 124 PBR materials, environment reflections |
| **Shadows** | Baked into floor textures | 2048² real-time shadow map redrawn every moving frame |
| **Specular** | Mostly none, or baked into the matcap, so nothing shimmers | Clearcoat, metal and gloss everywhere, so specular shimmers in motion |
| **Geometry** | Low poly; small detail lives in textures | 375 k triangles; detail like vents and grilles is real geometry, so moiré |
| **Meshes / draw calls** | Few merged meshes, shared materials | 133 meshes, 127 materials, ~200 calls per pass (merging already helps) |
| **Assets** | Small, compressed | ✔ Same: ~2 MB of Draco GLBs |
| **Physics** | Cannon.js with simple box, sphere and cylinder colliders, separate from visuals | No physics, so not applicable |
| **AA** | MSAA at a high pixel ratio; it works because flat baked shading has nothing for AA to fight | MSAA plus a 32-sample rest accumulation (high tier only) |

His site is fast and clean because there is almost nothing expensive or high-frequency to render. Yours renders a photoreal scene in real time, so you pay for it in both frame time and aliasing.

## 8. Top 5 changes to make first

1. **F4:** Set the browser's Windows GPU preference to High performance, and gate the frame monitor on `sceneReady`. This removes the false `lite` demotion. Five minutes, no visual risk.
2. **F2:** Enable `RestAntialias` on the medium tier (one line, `Scene.tsx:488`). Clean still frames on the Iris Xe.
3. **F5 + F6:** Render shadows only when the scene changes, and drop the ABXY button's transmission. Measured **−2.35 ms/frame** on the RTX (8.4 → ~6.0).
4. **F3 + F7:** Bake the vents, grille and ribs into textures, and decimate the controller, knob logo and stylus. This fixes most of the visible moiré and cuts ~100 k triangles.
5. **F1:** Bake lighting in Blender and move most materials to `MeshBasicMaterial`, with lightmaps in KTX2. It's the biggest job and the change that makes the site look like Bruno's.

---

*Raw data: the per-run JSON and screenshots are in the session scratchpad at `C:\Users\BHYRES~1\AppData\Local\Temp\claude\d4a3a8d56385c1f8\ffba2456-a5f4-4499-8a91-cd7d1dcefb72\scratchpad\pw\` (`chrome.json`, `pwchromium.json`, `*-desk-rest.png`, `*-zoom.png`), and the gltf-transform reports are in `...\scratchpad\gt\`.*
