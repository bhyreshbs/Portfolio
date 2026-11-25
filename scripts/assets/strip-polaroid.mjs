#!/usr/bin/env node
/**
 * fix.md 2.7 (F11): the polaroid GLB carries its own card and a 1024 px placeholder photo
 * (~168 KB of JPEG), which the page drops at runtime because the card is drawn in code.
 * Writes a copy without them to public/models/v2/ (the original GLB stays untouched, fix.md
 * rule 3), Draco-compressed like the rest.
 *
 *   node scripts/assets/strip-polaroid.mjs
 */
import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";

const root = resolve(import.meta.dirname, "../..");
const src = join(root, "assets-src/blender/polaroid/polaroid.glb");
const out = join(root, "public/models/v2/polaroid.v1.glb");
const DROP = ["Polaroid_Card", "Polaroid_Photo"];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "draco3d.decoder": await draco3d.createDecoderModule(),
  "draco3d.encoder": await draco3d.createEncoderModule(),
});
const doc = await io.read(src);
for (const node of doc.getRoot().listNodes()) {
  if (DROP.includes(node.getName())) node.dispose();
}
await doc.transform(prune());
const missing = DROP.filter((n) => doc.getRoot().listNodes().some((x) => x.getName() === n));
if (missing.length) throw new Error(`still present: ${missing.join(", ")}`);
doc.createExtension(KHRDracoMeshCompression).setRequired(true);
await io.write(out, doc);

const kb = (f) => `${(statSync(f).size / 1024).toFixed(0)} KB`;
const r = doc.getRoot();
console.log(`${kb(src)} -> ${kb(out)}  (${r.listNodes().length} nodes, ${r.listMaterials().length} materials, ${r.listTextures().length} textures)`);
console.log("nodes:", r.listNodes().map((n) => n.getName()).join(", "));
