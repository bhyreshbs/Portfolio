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

# Two layouts: side by side, and stacked (phones, upright tablets)

The stacked layout is under development and not shown: below the `side:` breakpoint the site is covered by a coming-soon page
(`SmallScreenGate` in `StatusPages.tsx`, `.small-screen-gate` in `globals.css`). Leave it in place until the user says phones are ready.


`side:` (768 px wide and up, and at least 0.85 wide to high) puts each section's panel left of the desk; `stack:` (everything else:
phones, portrait tablets) puts the heading at the top, the desk's object in the middle and the body on its own card at the bottom
(`SceneStop` `pinned`; the camera uses the `tall` poses in `Scene.tsx`, framed for the band between heading and card). `short:` (under
520 px tall: a phone held sideways) drops ledes and uses the compact Work picker. The variants are in `tailwind.config.ts` (restart
Vite after changing them) and `src/utils/layout.ts` (`isSideBySide()`); the rack-focus text (`src/scroll/shotText.ts`) runs on both layouts, scroll snapping on side-by-side only (phones scroll natively).
Check motion with a screencast while scrolling (wheel or touch drag), not stills taken after the scroll has settled: text and cards must come in
and go out with the scroll, never overlap, and never start on a timer after the camera has landed (the laptop terminal fills in as it approaches).
A phone pose is checked by where the object lands on screen: `lookFor()` style maths (object centre at 42 to 43% of the height).

# The desk is baked in Blender (public/models/v2)

The scene is eight baked GLBs, not live-lit models: `room` (walls, slat wall, shelf, sign), `floor` (floor, rug), `desk` (desk, chargers), `tech`, `items`, `stylus`, `card`, `screens`.
Lighting is baked into WebP atlases; materials are unlit (`KHR_materials_unlit`), so there are no lights, shadows or environment
in `Scene.tsx`. Only the three screens, the stylus and the polaroid card are separate, because they move or show live content.
Two themes: night (`public/models/v2`) and daylight (`public/models/v2/light`, same geometry, other atlases; only the visitor's set is downloaded, `models.tsx`). The first-visit build intro plays in the dark theme only.
By day each section panel sits on a paper card (`globals.css`, faded with the text through `--focus` from `shotText.ts`) rather than a fade over the room, so the room keeps its colours.
Switching theme sweeps the other set in (`themeSweep.tsx`, store fields `modelTheme` and `themeSweep`): it loads beside the current one, both draw with dithered discard
against a world-space front that leaves the window (night to day) or runs back to it (day to night), and the section panels dip out and come back in the new theme,
whose classes change while they are hidden, with colour transitions held off (`applyTheme` in `sceneStore.ts`). Kept smooth by: the other set downloading
when the pointer reaches the theme button and its atlases uploading at idle (`themeHooks`, `Prefetch`), the sweep shaders compiled at idle after load (`warmUp`),
and the full-screen scrim staying on its own layer (`will-change` in `globals.css`). Measure with long-animation-frame entries, and a trace for GPU raster. Reduced motion, or a desk not yet loaded, changes at once. The two sets are separate bakes (different meshes), so never blend their atlases on one mesh.

Rebuild after changing `assets-src/blender/workbench/workbench.blend` (Blender 5.3 portable, run headless with `-b`, never inside
the GUI for bakes; `blender.exe -b <blend> --python <script> -- <args>`):

1. `scripts/assets/bake.py [--theme light] --group room|floor|desk|tech|items|stylus|card|screens --size 2048 --samples 256 --decimate <tris> --out assets-src/bake/<run>`
   (`stylus` uses `--frame axis`, `card` uses `--albedo --frame Polaroid_Card_Root`). `--dry` reports texel density without baking.
   Faces no site camera sees (stops, flights and intro, read from `POSES`/`INTRO_FROM` in `Scene.tsx`) go to a low-res `~far`
   part, so move a stop and re-bake. The atlas is denoised from the linear bake, guided by albedo and normal bakes (`denoise.py`).
2. `scripts/assets/export-layout.py -- assets-src/bake/layout.json`, then copy changed poses into `src/components/workbench/layout.ts`
   (also the `*_frame.json` files for the stylus and the card).
   `--theme light` bakes the daylight set: `theme-light.py` holds its numbers (window light, wall colour, night lights off, matte overrides for dark satin finishes that would mirror the window and read grey, and the tone map: Khronos PBR Neutral, so a base colour shows as itself); card and screens are shared.
3. `node scripts/assets/pack-models.mjs assets-src/bake/<run> [--theme light]` (WebP, Draco, unlit), then `npm run check:assets` (budgets per theme).
4. `scripts/assets/polaroid-card.py` redraws the polaroid photo and back (needs Pillow); `scripts/assets/chargers.py` rebuilds the chargers.

Exported UVs run top to bottom (glTF), canvas textures bottom to top, so canvas textures on the screens are flipped with `flipV`.
`assets-src/bake/` is git-ignored. The feedback form writes to Supabase (`supabase/migrations`, env vars in `.env.example`).

# First-visit build intro (stands in for the cinematic intro)

On the first visit of a session (not on the lite tier) the preloader (`src/components/ui/preloader/Preloader.tsx`) becomes a
"Hold to enter" gate, and entering plays `src/components/workbench/construct.tsx`: edge lines (found in `edges.worker.ts`)
spread out from the desk, then the baked surfaces fill in tile by tile, then the page is revealed. Store field `build`
(`off | preparing | ready | playing | done`) links the two. Material copies and lines exist only during the build; the
originals go back after. In dev, `?buildAt=1.6` holds the build at that second.

The build has three looks, all shaders on those copies (no Blender): fat screen-space edge lines (instanced quads,
deduplicated on a 6 mm grid in the worker), a see-through blue hologram stage (stipple, scanlines, lit silhouettes, bright tile edges) just
ahead of the solid front, the lines staying over it until a tile turns solid with a soft blue glint (added light, never a
grey or white fill), and a power-on (the room starts dark with its lights hidden, the LED bars flicker on, then the logo,
the desk lamp, the screens boot like a CRT, then the room light rises). The solid front is timed to the visible room
(`VISIBLE`, 2.6 m from the desk), not to `REACH`, so the power-on follows the fill after a short beat; check the whole
sequence with a screencast, not stills. Bar, logo and screen positions and times are constants at the top of
`construct.tsx`; the screen meshes are found by name (`screen_monitor`, `screen_laptop`, `screen_tablet` in `objects.tsx`).
Sound is synthesised with the Web Audio API in `src/audio/introSound.ts` (no audio files): a soft chord swell while holding, then cues
fired on the build clock. The gate's "Sound on / off" toggle is stored in localStorage `intro-sound`.

# Cinematic intro (in progress, not on the site)

A pre-rendered Cycles intro (hooded character, home hallway, wood-grain steel door, the room, the chair) that hands off to the live desk.
The plan, part order and status are in `intro-plan.html`; `CINEMATIC_INTRO_MICRO_DETAILS.md` is the spec (its "Direction Changes"
section wins). Work one part at a time and stop for review after each.

- `assets-src/blender/intro/intro.blend` links `workbench.blend` (never modify the workbench for the intro). Rebuild it headless, in
  order: `scripts/assets/intro-setup.py`, `intro-part01.py` (room shell, hallway, photo frames, lights on `Intro_Lights_Ctrl`: `downlights`, `footlights`, `picture_lights`),
  `intro-part02.py` (door; `Door_Ctrl` props `open`, `lock_turn`, `handle`, `room_glow`). Each part script clears and rebuilds its own collections.
- Part 03 (character) is paused: the model will come from Tripo AI (GLB in git-ignored `assets-src/sources/intro/character/`), see `intro-plan.html`.
- Review with `scripts/assets/intro-preview.py -- scratch/intro-preview/<run> [views]` and `intro-sheet.py`, not final renders.
- After setting a ctrl prop from Python, call `update_tag()` and `frame_set()` before reading driven objects. Driver expressions max 256 chars.
- The user's photos (`assets-src/intro/photos/`) and the reference clip in `assets-src/reference/` are never committed without asking.
