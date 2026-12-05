# CINEMATIC INTRO — MICRO-DETAILS, PHYSICAL REALISM & SOUND DESIGN

## Core Direction

Treat the opening sequence like a meticulously directed AAA game cinematic or high-end film scene.

Do not animate objects merely to make them move. Every movement must have a physical cause, believable timing, appropriate resistance, contact, and corresponding sound.

Pay attention to small details: hand placement, finger movement, wrist rotation, door-handle mechanics, footsteps, clothing movement, shadows, chair friction, body weight, room acoustics, and changing music volume.

The character must remain the same person throughout the sequence, wearing the same black hoodie. Never reveal the face.

---

## Direction Changes (2026-12-02) — these override the sections below

The shot-by-shot plan is `intro-plan.html` (repo root). Where this section and an older section disagree, this section wins.

- **2026-12-06, character from images (overrides "built in Blender" / MPFB below):** the character is made from photoreal four-view images (ChatGPT: front, left, back and right, flat studio light, hood up with the face in shadow, no logo) turned into a model with Tripo AI (multiview; Smart Mesh in quads, plus an HD model whose detail is baked onto it). In Blender it is scaled to 1.78 m, gets real fleece materials and the real logo as a puff-print decal between the shoulder blades, then goes to Mixamo. Paused until the user brings the model.
- **2026-12-05, home hallway (overrides the bunker bullets below):** the passage is now a hallway in his home, not a bunker: the room's own plaster on the walls and ceiling (same dark colour), the room's floor tiles running through the door, a painted skirting, recessed deep-baffle downlights (warm, ~2700 K) every 1.5 m with low wedge step lights between them, a light switch by the door and a coir doormat. No concrete, conduit, cable tray, bulkheads, CCTV, extinguisher, stencil or haze. The photo frames and picture lights stay. The **door** is a steel security door with a printed **walnut wood-grain** finish under a satin lacquer, two pressed panels per face, a moulded architrave on the hallway side and a polished black granite threshold; no kick plate. The rotary lock, levers, hinges and closer stay. The lights are driven from `Intro_Lights_Ctrl` (`downlights`, `footlights`, `picture_lights`; each downlight also has `lamp_on`).

- **Look:** highly realistic and very cinematic. It should feel like walking into a **secret bunker**, a secretive location. Every frame renders in **Cycles**, not EEVEE, with real-camera behaviour (35/50/85 mm lenses, shallow depth of field, focus pulls, 180° shutter motion blur, a very small handheld drift on follow shots) and a film finish (AgX, cool shadows, slight vignette and chromatic aberration, soft bloom, fine grain). Letterboxed 2.39:1 for the story; the bars open at the reveal.
- **Opening (replaces "Darkness, Footsteps and Hallway Reveal" as the first beat):** inspired by the emblem reveal in *The Amazing Spider-Man 2* (2014), not copied, and none of the film's footage or score is used. A fully black screen; the user's logo appears out of the dark (a raised print, lit by one raking light); it turns out to be the print on the back of his hoodie; the camera pulls back to him standing in the passage. Heroic music in a similar mood. After the reveal, wind gushes in slowly under the music, then the footsteps fade in the same way.
- **The logo reacts to the fabric:** the hoodie is a real cloth simulation. The logo is part of the hoodie's surface, so it stretches, creases and swings with every step, and a slow draught ripples it in the opening. It is stiffer than the fleece, like a real puff print.
- **Hood up**, always: no face and no hair are ever visible.
- **Logo on the hoodie is allowed.** It already appears in the site UI (the navbar); the "no logo on objects" rule is for the desk objects.
- **Room and passage:** the workbench is in a closed room. The door is in the front wall, straight across from the workbench, so passage, door and desk sit on one line. Outside the door is a dark **bunker passage** (about 1.4 m wide, 6 m long): board-formed concrete walls with formwork seams, tie holes, water stains and efflorescence; a worn, damp sealed-concrete floor with a drain; exposed conduit, cable tray and caged bulkhead lights that clunk on one after another; a small security camera above the door; thin haze in the light shafts.
- **The user's photos** hang along the passage walls as framed prints (black metal frames, white mounts, glass), each lit as he passes. The user provides them (`assets-src/intro/photos/`).
- **Door:** still modern and minimal with the round rotary lock and handle (Section 2), but now a heavy matte-black steel security door, about 60 mm thick, in a steel frame with rubber seals and a closer.
- **The room stays the baked workbench room** so it matches the live site; the bunker character belongs to the passage and the door.
- **Interactive, like a game (not a passive video):** like realistic games that mix cutscenes with playable moments. The logo opening, the passage walk, the sit and the reveal play by themselves. At the **lock, the door and the chair** the story waits in a seamless idle loop, and the visitor's drag, touch or key moves those pre-rendered segments frame by frame (turn the lock, push the heavy door with weight and momentum, pull the chair). Sound cues fire on frame crossings in either direction. Mouse, touch and keyboard all work; after 15 s without input the action plays by itself; Skip/Esc always work. A slight look-around from overscan frames, off under reduced motion. The camera stays on its rendered path (free movement would need a live 3D passage, which would lose the realism).
- **Duration:** about 29.5 s of cutscene, under the 30 s ceiling, plus however long the visitor spends playing.

---

## 0. Production Approach — Decided

### Tool choice: Blender, not AI-generated video

The intro is built in Blender using the existing workbench scene, character and camera. AI video generation is **not** used for any shot.

Reasons:

- AI video is unreliable at exactly what this spec depends on: finger-to-object contact, a lock visibly rotating with the wrist, correct hinge pivots, a chair dragged before sitting, and an identical hoodie across shots.
- The intro must hand off seamlessly into the live Three.js workbench. Only Blender can render from the same scene, camera, lighting and assets, so the last intro frame matches the first interactive frame.
- A hand-built cinematic demonstrates real 3D, animation and audio skill in the portfolio; an AI clip reads as generic.

AI tools may be used only as side assets: an original music track (licence terms must be checked and recorded) or sound-effect variations. Never for picture.

### Delivery: pre-rendered video, then handoff to live Three.js

Do **not** run the intro as a real-time skinned-mesh animation in the browser. A rigged character with finger IK, hoodie deformation, door and chair animation would stutter on mid-range laptops and phones.

Instead:

1. Render the intro from Blender in Cycles (decided 2026-12-02, for realism; rendered overnight in chunks) as a compressed video.
2. Play it in a full-screen `<video>` element layered above the Three.js canvas.
3. Load the Three.js scene in the background while the video plays.
4. The final video frame uses the exact camera transform, focal length and lighting of the interactive scene's starting view.
5. On the last frame, crossfade (or hard-cut on the matched frame) from the video to the live canvas, then hand control to the existing GSAP/scroll logic.
6. Export the camera's final transform from Blender and verify it numerically against the Three.js camera (position, rotation, FOV conversion from mm focal length).

### Video encoding targets

- Primary: 1920×1080, H.264 MP4 (`-preset veryfast` for drafts, slower preset for final), plus a WebM/AV1 variant if size allows.
- Mobile: 1280×720 variant selected by screen width / connection.
- Target total size: roughly 6–15 MB for the desktop variant.
- Poster frame: first black/hallway frame, so nothing flashes before playback.
- Audio is **not** baked into the video file (see Section 3 — it is mixed live with Web Audio).

### Scope controls (non-negotiable)

This is a solo project; the spec is AAA scope. Keep it shippable:

- **Duration:** 15–25 seconds total. Hard ceiling 30 seconds.
- **Skip button:** visible from the first second (e.g. "Skip intro" bottom-right, keyboard `Esc`/`Space`). Skipping jumps straight to the handoff state with music at its indoor level.
- **First visit only:** autoplay the intro once; store a flag (in `localStorage`, wrapped in try/catch) and offer a "Replay intro" control afterwards.
- **Reduced motion:** if `prefers-reduced-motion` is set, skip the intro by default.
- **Autoplay policy:** browsers block audio autoplay. Begin with a minimal "Click to enter" / "Enter" screen (styled as part of the darkness), which unlocks the AudioContext before the footsteps start.

---

## 1. Darkness, Footsteps and Hallway Reveal

- Begin with a completely dark screen (this doubles as the "Enter" gate that unlocks audio).
- Start with subtle environmental ambience.
- Footsteps should be heard before the character or hallway becomes visible.
- Footsteps should sound like someone approaching from a distance.
- Gradually increase their loudness as the character approaches.
- Use realistic left-right footstep positioning and subtle changes in reverberation.
- The footsteps should have appropriate weight, not sound like generic repetitive effects.
- Slowly reveal the hallway through controlled lighting.
- Show the character from behind or through a partial silhouette.
- Reveal the door gradually, with a cinematic camera movement.
- Include subtle environmental details such as floor reflections, wall shadows and light falloff.

**Time budget:** ~3–4 s.

## 2. Modern Door and Mechanical Lock Interaction

The door must look like a premium modern architectural door, not a traditional wooden door with an ordinary lever handle.

### Door design

- Contemporary, minimal, premium-looking door.
- Modern rounded lock/handle mechanism.
- Use a circular or rounded rotary lock component with realistic metallic material.
- A modern rounded handle integrated into the locking mechanism.
- Physically believable hinges and door thickness.
- Premium brushed metal, matte black or dark metallic finish.
- Realistic reflections and subtle surface imperfections.

### Hand interaction — extremely important

The character must physically operate the lock.

1. Character approaches the door and slows down.
2. Body movement settles naturally before reaching.
3. Right or left hand moves toward the rounded lock.
4. Fingers approach and make contact with the rotary component.
5. Fingers wrap around the rounded lock/handle.
6. Wrist rotates the lock in a believable direction.
7. The rounded mechanism must visibly rotate with the hand.
8. Include a subtle mechanical click when the lock reaches its unlocked position.
9. The hand then moves naturally to the door handle.
10. Character grips the handle and operates it.
11. The latch retracts with a subtle metallic/mechanical sound.
12. The character pushes the door open.

Do not fake this by simply rotating the door while the hand remains disconnected.

The fingers, palm, wrist, lock, handle and door must interact convincingly **in every frame where they are visible**.

### How to achieve this efficiently (film technique)

- **Cut on action.** The lock interaction does not need to be one continuous wide shot. Use:
  - Shot A (medium, from behind): character arrives, settles, hand begins to reach. Cut as the hand starts moving.
  - Shot B (tight close-up on the lock): only the hand, sleeve cuff and lock in frame. Fingers wrap, wrist rotates, click, hand moves to handle, latch retracts.
  - Shot C (wider): door swings open, light spills out.
- **Separate hand rig for Shot B.** Use a dedicated high-detail hand + sleeve rig (or the main rig with the camera framing only the hand). Build a small pose library: open, approach, contact, wrap, rotated-wrapped, release. Blend between poses with keyframes.
- **Parent the lock to the hand during rotation.** Use a Child Of constraint (animated influence) or drive the lock's rotation from the wrist bone with a driver, so they cannot drift apart.
- Match hand position and sleeve state across cuts so continuity holds.

### Door-opening animation

- Door rotates around the actual hinge axis (set the door object's origin on the hinge line).
- Use believable acceleration and deceleration.
- The door should have physical weight and slight resistance.
- The opening movement should not be instantaneous.
- Add subtle hinge creaking, latch movement and mechanical sounds.
- Include a gentle door movement sound that changes with the opening angle.
- Light from inside the room should spill into the dark hallway.
- Hallway shadows should change as the door opens.
- The character should pause naturally if necessary, then move forward.

The door must not simply disappear, slide sideways or rotate around an incorrect pivot.

**Time budget (Sections 2 total):** ~5–6 s.

---

## 3. Entering the Room — Spatial Music Transition

This is an important cinematic detail.

The room should already have music playing before the character enters.

The music should not suddenly start when the door opens.

### Sound concept

Imagine a room where someone has already left music playing through speakers.

From the hallway:

- Music is faint and distant.
- It sounds muffled because the character is outside the room.
- High frequencies are slightly reduced.
- The music has a natural indoor-room reverb.
- The closed door should reduce the perceived sound level.

When the door opens:

- The music becomes gradually clearer.
- More high-frequency detail becomes audible.
- The music level increases naturally.
- The room's acoustic character becomes more noticeable.

When the character enters:

- Music should become progressively louder and clearer.
- The sound should feel like the listener is physically moving closer to the speakers.
- The music should transition from distant/muffled to clear/full.
- Once inside, establish the normal room music level.

### Technical audio implementation

Use the Web Audio API. Because the picture is a pre-rendered video, **audio is mixed live in the browser and driven by the video's timeline**, not baked into the video file.

Implement:

- An `AudioContext` unlocked by the "Enter" click.
- A music source that begins playing during the hallway sequence and loops seamlessly into the portfolio.
- Signal chain for music: `source → BiquadFilter (lowpass) → Gain (distance) → Convolver/dry-wet mix (room reverb) → music bus → master`.
- Separate buses for music, ambience and SFX, each with its own gain.
- **Automation keyed to `video.currentTime`**, not wall-clock timers:
  - Export a JSON cue sheet from Blender (frame numbers of door-open start, door fully open, threshold crossing, etc.) and convert frames to seconds.
  - In a `requestAnimationFrame` loop (or `requestVideoFrameCallback` where supported), read `video.currentTime` and set target values with `setTargetAtTime` for smooth ramps.
- Low-pass cutoff: ~600–900 Hz in the hallway with door closed → opens progressively as the door angle increases → ~18–20 kHz once inside.
- Gain: distant level in hallway → rises with door angle and character position → settles at the indoor level.
- Reverb wet mix: higher in hallway (heard through room) → lower and more direct once inside.
- On skip: ramp all parameters to their final indoor values over ~0.5 s, never jump.
- On pause/tab hidden: suspend the `AudioContext` and resume in sync with the video.

The music should feel continuous across the entire door-entry transition and into the interactive portfolio.

IMPORTANT:
Do not use copyrighted commercial music without permission. Use an original instrumental track or properly licensed music. If an AI music generator is used, confirm its licence allows commercial/portfolio use and keep a record. Select a track that suits the cinematic atmosphere.

Do not let the music overpower footsteps, door sounds or other important sound effects (duck the music bus by 2–4 dB under key SFX).

---

## 4. Character Entering and Moving Toward the Workbench

After opening the door:

- Character moves naturally through the doorway.
- Camera follows from behind.
- Character must not teleport into the room.
- Maintain realistic walking speed and foot placement.
- Ensure feet do not slide across the floor.
- The body should have natural weight transfer.
- Arms should swing subtly.
- Hoodie should respond to body movement.
- Add subtle fabric movement and friction sounds.
- Lighting changes naturally as the character moves from hallway to room.
- The door remains physically present behind the character.

Maintain visual continuity in character proportions, clothing, lighting, movement direction and camera position.

### How to achieve this efficiently

- **Walk cycles from mocap.** Use Mixamo or ActorCore walk/stop/turn clips retargeted to the existing rig, then clean up in Blender's NLA editor.
- **Fix foot sliding** by matching root motion to the walk path (Follow Path or root-motion baking) and locking feet with IK during contact phases.
- **Hoodie movement without full cloth sim.** From behind, a few shape keys (hem sway, hood bounce) driven by spine/hip bones, or a light spring-bone setup, is enough and renders reliably. Use cloth simulation only if render time allows and results are stable.

**Time budget:** ~2–3 s (the hoodie transition below covers the rest of the walk).

---

## 5. Hoodie Logo Cinematic Transition

As the camera approaches the back of the black hoodie:

- Focus gradually shifts toward the logo.
- Fabric texture should remain visible initially.
- Logo becomes the central subject.
- Camera pushes closer until the logo fills the frame.
- The fabric transitions away through an original shader/mask effect.
- Logo separates into a graphic form.
- It expands and transforms into a visual transition.
- Use controlled motion blur, distortion and sound design.
- Create a seamless match cut into the next shot.

The transition should feel like the camera is travelling through the user's identity/logo.

Do not copy any existing film's logo animation or transition.

> **2026-12-02:** this push-in transition is replaced by the logo opening at the start (see "Direction Changes"): the logo appears from the dark and is revealed as the print on his hoodie. That opening is inspired by the emblem reveal in *The Amazing Spider-Man 2*, with the user's own logo, music and sound, and none of the film's material.

### Practical note

This transition is also a **useful edit point**: it hides the time and distance between the doorway and the workbench, so the walk across the room does not need to be shown in full. The shot after the match cut can begin with the character already near the chair.

**Time budget:** ~2 s.

---

## 6. Workbench Arrival and Chair Interaction

The character now walks directly toward the existing workbench.

IMPORTANT: Reuse the existing Blender workbench environment, character assets, camera setup and animations wherever possible. Do not rebuild or duplicate the existing scene.

### Approaching the chair

- Character walks toward the chair at a natural pace.
- Character slows down when reaching it.
- Body orientation adjusts toward the chair.
- Character pauses briefly.
- Character reaches backward or sideways toward the chair.
- Hand makes believable contact with the chair.
- Character grips an appropriate part of the chair, such as the backrest or armrest.

### Dragging the chair

The chair must actually be dragged backward before sitting.

Do not simply move the character into a sitting pose while the chair remains stationary.

Required sequence:

1. Character reaches for the chair.
2. Hand establishes contact with the chair.
3. Character pulls the chair backward.
4. Chair legs or wheels move realistically across the floor.
5. Chair movement has believable acceleration and friction.
6. Include appropriate chair movement sounds:
   - Wheel rolling or floor friction.
   - Subtle mechanical movement.
   - Small contact sounds where appropriate.
7. Character positions their body in front of the chair.
8. Character turns and aligns their body with the seat.
9. Character bends their knees and lowers their body.
10. Character makes physical contact with the seat.
11. Chair responds subtly to the character's weight.
12. Character settles into a natural sitting position.
13. Character adjusts posture slightly.
14. Chair may rotate or move subtly as the character settles.

The character must not float, snap, slide or pass through the chair.

Use appropriate IK constraints, contact points and animation blending wherever possible.

### How to achieve this efficiently

- Start from mocap clips (reach/pull, turn, sit-down) and blend them in the NLA editor.
- During the pull: hand IK target parented to the chair backrest (Child Of with animated influence), so hand and chair stay locked together while the chair is keyframed backward.
- During the sit: hip/pelvis contact marker on the seat; keyframe a small seat compression (scale or shape key on the cushion, slight downward chair-body offset).
- Camera framing can favour an over-the-shoulder angle during the pull, which hides minor hand imperfections while keeping the chair movement clearly visible.

### Workstation interaction

After sitting:

- Character adjusts their position.
- Hands move naturally toward the desk.
- One hand may approach the mouse and the other the keyboard.
- Monitor lighting subtly illuminates the hoodie and hands.
- Screens should already have appropriate visual content or activate naturally.
- The camera gradually settles into the final over-the-shoulder composition.
- **The final composition must exactly match the Three.js scene's starting camera** (see Section 0 handoff).
- The room music continues at its established indoor volume.
- Introduce subtle workstation ambience.
- The opening cinematic transitions into the actual interactive portfolio.

**Time budget (Section 6 total):** ~5–7 s.

---

## 7. Sound Design — Every Action Has a Sound

Create a dedicated sound timeline synchronized with animation events.

| Action | Sound |
|---|---|
| Initial darkness | Subtle hallway ambience |
| Approaching character | Distant footsteps increasing in volume |
| Character stops | Final footstep and subtle clothing movement |
| Hand reaches lock | Subtle fabric and hand contact |
| Lock rotates | Mechanical rotary click |
| Lock unlocks | Small metallic confirmation click |
| Handle operates | Latch mechanism |
| Door begins opening | Hinge creak and door movement |
| Door opens | Changing room acoustics and music clarity |
| Character enters | Footsteps changing from hallway to room acoustics |
| Hoodie transition | Original cinematic transition sound |
| Walking to desk | Footsteps and subtle clothing movement |
| Chair pulled | Wheel movement or floor friction |
| Character sits | Seat compression and subtle mechanical response |
| Character adjusts | Small chair movement and fabric sounds |
| Hands approach workstation | Subtle desk/keyboard/mouse contact |
| Portfolio begins | Music and workstation ambience continue |

Avoid using the same generic sound effect repeatedly: keep 3–5 variations per repeated sound (especially footsteps) and randomise slight pitch/gain per trigger.

Sounds must be synchronized with actual animation events, not triggered at arbitrary timeline positions.

### Implementation

- In Blender, mark every sound event with a **timeline marker** named after the cue (e.g. `step_L_03`, `lock_click`, `latch`, `hinge_start`, `chair_roll_start`).
- Export markers to a JSON cue sheet with a small Python script (`frame → seconds` at the project frame rate).
- In the browser, fire each SFX when `video.currentTime` crosses its cue time; schedule with `AudioBufferSourceNode.start(when)` for sample-accurate timing.
- On seek/skip, cancel pending cues and do not replay passed ones.

### Sources

- Footsteps, fabric, door, latch, chair: CC0 / properly licensed libraries (e.g. Freesound CC0), or recorded Foley (a real door handle, a real office chair and a phone recorder go a long way).
- Transition sound: original, layered from whooshes/risers/sub hits.
- Keep a `LICENSES.md` listing every audio source and its licence.

---

## 8. Animation and Physical Accuracy Requirements

Pay attention to:

- Correct object pivots and origins.
- Realistic door hinge rotation.
- Lock rotation connected to hand movement.
- Finger and wrist articulation.
- Hand-to-object contact.
- Character foot placement.
- Body weight transfer.
- Natural walking and stopping.
- Clothing movement.
- Chair movement and friction.
- Sitting posture and weight response.
- Smooth animation blending.
- Correct shadows and reflections.
- Consistent lighting and spatial audio.

Use Blender rigging, inverse kinematics, constraints, animation actions and physics where appropriate.

Do not use physics everywhere unnecessarily. For important interactions, controlled animation with well-defined contact points is often more reliable than uncontrolled real-time simulation.

Realism is required **on screen**, not in parts the camera never sees. Shot choice, framing and cuts are legitimate tools for achieving believable results within a solo production budget — but anything visible in frame must hold up.

---

## 9. Materials & Textures (PBR)

Every surface uses physically based (PBR) materials built on Blender's Principled BSDF, with free CC0 texture packs instead of hand-painted textures.

### Material list

| Object | Material direction | Suggested source |
|---|---|---|
| Hoodie | Black cotton fleece / jersey; low sheen, soft roughness (~0.8–0.9), fine weave normal map; use Principled BSDF **Sheen** for the fuzzy edge highlight | ambientCG / Poly Haven fabric |
| Hoodie logo | User's own original logo as an image texture; slightly lower roughness than the fabric (screen-print look), on its own UV island or decal | Own artwork |
| Workbench | Dark walnut or oak; visible grain, varied roughness | Poly Haven / ambientCG wood |
| Door panel | Matte black or dark painted/laminate finish with subtle surface imperfections | ambientCG painted/plaster + roughness variation |
| Rotary lock & handle | Brushed metal: Metallic 1.0, roughness ~0.3–0.45, **Anisotropic** for the brushed streak; tiny scratches in the roughness map | ambientCG metal |
| Hallway floor | Polished concrete or stone with enough reflectivity for floor reflections | Poly Haven / ambientCG |
| Chair | Match the existing chair asset; fabric/mesh seat, plastic/metal base | Existing asset / ambientCG |

### Setup workflow (Node Wrangler)

1. **Download** a 1K or 2K PBR pack per material (Color/Albedo, Roughness, Normal; plus Metalness/AO/Displacement where provided).
   - Use the **OpenGL normal map** variant (`NormalGL`, `_nor_gl`). Blender, glTF and Three.js all use the OpenGL convention; DirectX normals make bumps look inverted.
2. **Enable Node Wrangler** (one-time): *Edit → Preferences → Add-ons → Node Wrangler*.
3. **Open the Shader Editor**: select the object → *Shading* workspace → *New* if it has no material.
4. **Auto-import maps**: select the Principled BSDF → `Ctrl + Shift + T` → select all map files → *Principled Texture Setup*. Node Wrangler creates and wires the Image Texture, Normal Map and Mapping nodes.
5. **Check colour spaces**: Color = *sRGB*; Roughness, Normal, Metalness, AO, Displacement = *Non-Color*. Node Wrangler usually sets this; verify anyway.
6. **Adjust scale** in the Mapping node so grain/weave is proportionate. Verify in Material Preview (`Z`).

### UV unwrapping — important correction

- **Workbench, door, hallway, chair parts:** *Smart UV Project* (`Tab → A → U → Smart UV Project`) is fine for hard-surface objects.
- **Hoodie: do NOT use Smart UV Project.** It scatters the UVs into random islands, which breaks the logo placement and creates visible fabric seams in the logo close-up. Instead:
  - First check whether the existing character already has clean UVs; if so, keep them.
  - Otherwise, mark seams along natural garment seams (sides, under arms, hood edge, cuffs) and use regular *Unwrap*.
  - Give the logo area its own straight, undistorted UV island (or a separate decal texture/UV map) so the logo is crisp for the Section 5 push-in.
- Unwrap **before** final rigging/animation work; changing UVs on a rigged mesh is safe, but do it on the rest pose and re-check deformation in motion.

### Texture resolution & VRAM budget

- Workbench, hallway, door, chair: **1K–2K** maps.
- Hoodie body: **2K**.
- Hoodie logo / fabric in the macro close-up: **2K–4K**, only for that shot if needed.
- On a low-VRAM GPU (e.g. 4 GB), avoid stacking several 4K materials in one shot; if renders crash or slow down, drop non-hero maps to 1K.

### Keeping Blender and Three.js consistent

The workbench, chair and room also appear in the **live Three.js scene** after the handoff, so they must look identical in both:

- Use only glTF-compatible material setups on those objects: Principled BSDF fed by Image Textures, Normal Map node and simple Mapping (exported via `KHR_texture_transform`).
- Procedural nodes, Mix nodes and complex node trees do **not** export to glTF. If a material uses them, **bake** to Color/Roughness/Normal images first.
- Export as glTF/GLB and compress textures for the web (KTX2/Basis or WebP).
- Match Blender's view transform (AgX/Filmic) with Three.js tone mapping and exposure; compare the final intro frame with the first live frame side by side.
- The hoodie and door only appear in the pre-rendered video, so they can use Blender-only features (Sheen, Anisotropic, displacement) freely.

### Licensing

- **Poly Haven** and **ambientCG**: CC0, so free for portfolio/commercial use.
- **BlenderKit**: licences vary per asset (some CC0, some royalty-free under BlenderKit's own licence); check each one.
- Record every texture source in `LICENSES.md` alongside the audio sources.

### Automating with Claude (optional)

Claude can drive Blender through an MCP connection or by writing Blender Python (`bpy`) scripts:

- **Official Blender Lab MCP server**: requires Blender 5.1+ and its add-on.
- **Community "MCP for Blender"** (formerly `blender-mcp`, by ahujasid): includes Poly Haven asset integration.
- **Plain `bpy` scripts**: run from Blender's Scripting tab, no extra setup.

Good uses:

- Pulling CC0 textures from Poly Haven and creating base Principled BSDF materials (e.g. matte black door, brushed-metal lock).
- Batch-renaming objects and materials.
- Exporting the final camera transform and timeline sound markers to JSON for Three.js (Sections 0, 3 and 7).

Leave to hand-tuning:

- Hoodie UV seams and logo placement.
- Fabric sheen and roughness for the macro close-up.
- Visual lighting/colour match between the Blender render and the live Three.js canvas.

**Safety:** these MCP tools run AI-generated Python inside Blender with no guards. Always save a backup of the `.blend` file before letting any automation modify it (see Section 11, step 6).

---

## 10. Performance & Fallbacks

| Risk | Mitigation |
|---|---|
| Large video slows first load | Show the dark "Enter" gate immediately; stream video with `preload="auto"` after first interaction; serve 720p to small screens/slow connections |
| Three.js scene not ready when video ends | Preload scene during playback; if not ready, hold on final video frame (already matches scene) until it is |
| Visible jump at handoff | Match camera transform, FOV, colour management (Filmic/AgX → sRGB) and exposure between Blender render and Three.js; test with frame-by-frame overlay |
| Audio blocked by autoplay policy | "Enter" click unlocks `AudioContext` before playback |
| Audio drifts from picture | Drive all cues from `video.currentTime`, never independent timers |
| Users bounce during intro | 15–25 s length, Skip from second 1, first-visit-only autoplay |
| Motion sensitivity | Respect `prefers-reduced-motion` |
| Render time too long | EEVEE for all shots; Cycles only for hero close-ups if needed; render as image sequence so failed frames can be re-rendered |

---

## 11. Inspection and Approval Before Implementation

Before creating or modifying anything:

1. Inspect the existing Blender project and all linked assets.
2. Identify the existing character, workbench, chair, camera, lighting, materials and animations.
3. Determine which animations already exist, which can come from mocap, and which must be hand-keyed (expected: lock/hand close-up, chair grip/pull).
4. Inspect the existing website's Three.js and GSAP architecture.
5. Identify the exact starting camera of the interactive scene and how the video-to-canvas handoff will plug in without breaking existing functionality.
6. Create a backup before modifying project files.
7. Prepare a detailed shot-by-shot storyboard with per-shot durations (total 15–25 s) and the sound cue sheet.
8. Identify all new assets, animations, materials, textures and audio files required, with licence source for each.
9. Check existing UVs and materials: which objects already have clean UVs, which need unwrapping (hoodie with seams, never Smart UV Project), and which materials must be baked for glTF export (Section 9).
10. Explain the technical implementation of the door, lock, hand interaction, music transition, chair interaction and video handoff.
11. Identify performance risks and confirm the mitigations in Section 10.

**STOP AFTER THE AUDIT AND PRESENT THE PLAN FOR APPROVAL.**

Do not begin major implementation until the plan is reviewed and approved.

The final result must feel physically believable and cinematic. Every small action should have a reason, a response and an appropriate sound. Do not sacrifice visible physical realism for shortcuts — but use film craft (framing, cuts, mocap, pose libraries) to make that realism achievable.
