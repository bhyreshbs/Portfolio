#!/usr/bin/env node
/**
 * Turn the raw baked GLBs from Blender (assets-src/bake/<run>/) into the site's models (public/models/v2).
 *
 *   node scripts/assets/pack-models.mjs assets-src/bake/v12
 *   node scripts/assets/pack-models.mjs assets-src/bake/light1 --theme light   (daylight set -> public/models/v2/light)
 *
 * For each baked file:
 *   - the atlas PNG becomes WebP (EXT_texture_webp), same pixels, a fraction of the size
 *   - NORMAL/TANGENT attributes are dropped (unlit: nothing reads them)
 *   - the material is marked KHR_materials_unlit, so three.js builds a MeshBasicMaterial from it
 *   - the geometry is Draco compressed (the decoder is served from /draco)
 * Files missing from the run (card, screens when only the lit groups were re-baked) are left as they are.
 * Budgets are checked by `npm run check:assets`.
 */
import { readFileSync, mkdirSync, rmSync, existsSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRDracoMeshCompression, KHRMaterialsUnlit, EXTTextureWebP } from "@gltf-transform/extensions";
import { prune, dedup } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";

const root = resolve(import.meta.dirname, "..", "..");
const run = resolve(root, process.argv[2] ?? "assets-src/bake/v12");
const theme = process.argv.includes("--theme") ? process.argv[process.argv.indexOf("--theme") + 1] : "dark";
const outDir = resolve(root, "public", "models", "v2", ...(theme === "light" ? ["light"] : []));
mkdirSync(outDir, { recursive: true });

// [raw glb, atlas png (null: no texture), output name, webp quality]
const T = theme;
const JOBS = [
  // the room, floor and desk each have their own atlas (one shared atlas blurred the walls and the desktop)
  [`room_${T}.glb`, `room_${T}_dn.png`, "room.glb", 92],
  [`floor_${T}.glb`, `floor_${T}_dn.png`, "floor.glb", 92],
  [`desk_${T}.glb`, `desk_${T}_dn.png`, "desk.glb", 92],
  [`tech_${T}.glb`, `tech_${T}_dn.png`, "tech.glb", 90],
  [`items_${T}.glb`, `items_${T}_dn.png`, "items.glb", 90],
  [`stylus_${T}.glb`, `stylus_${T}_dn.png`, "stylus.glb", 92],
  ["card_flat.glb", "card_flat.png", "card.glb", 94],
  ["screens.glb", null, "screens.glb", 0],
];

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    "draco3d.decoder": await draco3d.createDecoderModule(),
    "draco3d.encoder": await draco3d.createEncoderModule(),
  });
// Pillow does the WebP encode; Windows has the py launcher, not always a python on PATH
const PY = process.env.PYTHON ? [process.env.PYTHON] : process.platform === "win32" ? ["py", "-I"] : ["python3", "-I"];
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;

for (const [rawName, pngName, outName, quality] of JOBS) {
  const rawPath = join(run, rawName);
  if (!existsSync(rawPath)) {
    console.log(`skip ${rawName} (not in ${run})`);
    continue;
  }
  const doc = await io.read(rawPath);
  const r = doc.getRoot();

  // 1. texture -> WebP
  if (pngName) {
    const webp = join(tmpdir(), `${outName}.webp`);
    execFileSync(PY[0], [...PY.slice(1), join(root, "scripts", "assets", "png2webp.py"), join(run, pngName), webp, String(quality)], { stdio: "pipe" });
    const tex = r.listTextures()[0];
    tex.setImage(readFileSync(webp)).setMimeType("image/webp");
    rmSync(webp);
  }

  // the screens carry a dummy texture only so Blender exports their UVs: drop it, keep the UVs
  if (!pngName)
    for (const m of r.listMaterials()) {
      m.setBaseColorTexture(null);
      for (const t of r.listTextures()) t.dispose();
    }

  // 2. no normals/tangents; 3. unlit materials
  const unlit = doc.createExtension(KHRMaterialsUnlit);
  for (const mesh of r.listMeshes())
    for (const prim of mesh.listPrimitives()) {
      for (const sem of ["NORMAL", "TANGENT"]) prim.setAttribute(sem, null);
    }
  for (const m of r.listMaterials()) {
    m.setExtension("KHR_materials_unlit", unlit.createUnlit());
    m.setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0).setRoughnessFactor(1);
  }

  await doc.transform(prune({ keepAttributes: true }), dedup());

  // 4. extensions on the way out
  if (pngName) doc.createExtension(EXTTextureWebP).setRequired(true);
  doc
    .createExtension(KHRDracoMeshCompression)
    .setRequired(true)
    .setEncoderOptions({
      method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER,
      encodeSpeed: 3,
      decodeSpeed: 5,
      quantizePosition: 14,
      quantizeTexcoord: 13,
    });

  const out = join(outDir, outName);
  await io.write(out, doc);
  const tris = r.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
  console.log(`${outName.padEnd(12)} ${kb(statSync(rawPath).size).padStart(9)} -> ${kb(statSync(out).size).padStart(8)}   ${Math.round(tris).toLocaleString()} tris`);
}
