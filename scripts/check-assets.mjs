#!/usr/bin/env node
/**
 * Asset budget check (fix.md 0.4). Reads every .glb under a folder and fails if any budget in
 * perf-budget.json "assets" is broken:
 *   - a GLB larger than maxGlbBytes
 *   - a texture larger than maxTexturePx on either side
 *   - more than maxSceneTriangles / maxSceneMeshes / maxSceneMaterials across all files
 *   - a material using a PBR-only extension (it would not survive the switch to MeshBasicMaterial)
 *
 *   npm run check:assets                 checks public/models/v2 (the new pipeline)
 *   npm run check:assets -- public       checks every GLB in public/ (the old assets fail; expected)
 */
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import draco3d from "draco3dgltf";

const root = resolve(import.meta.dirname, "..");
const dir = resolve(root, process.argv[2] ?? "public/models/v2");
const budget = JSON.parse(readFileSync(join(root, "perf-budget.json"), "utf8")).assets;
const TRIANGLES = 4;

function findGlbs(d) {
  let out = [];
  let entries;
  try {
    entries = readdirSync(d, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = join(d, e.name);
    if (e.isDirectory()) out = out.concat(findGlbs(p));
    else if (e.name.toLowerCase().endsWith(".glb")) out.push(p);
  }
  return out;
}

const files = findGlbs(dir);
if (files.length === 0) {
  console.log(`check:assets: no GLBs under ${relative(root, dir) || "."} yet, nothing to check.`);
  process.exit(0);
}

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "draco3d.decoder": await draco3d.createDecoderModule() });

const failures = [];
const rows = [];
// A visitor loads one theme at a time: the budgets are per scene. The night set is public/models/v2, the
// daylight set public/models/v2/light, and both share the card and the screens (kept in the night folder).
const SHARED = /[\\/](card|screens)\.glb$/;
const scenes = { night: { tris: 0, meshes: 0, materials: 0 }, light: { tris: 0, meshes: 0, materials: 0 } };
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;

for (const file of files) {
  const name = relative(root, file);
  const bytes = statSync(file).size;
  const doc = await io.read(file);
  const r = doc.getRoot();

  // triangles drawn: every primitive, once per node that uses its mesh
  let tris = 0;
  let meshNodes = 0;
  for (const node of r.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    meshNodes++;
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== TRIANGLES) continue;
      const idx = prim.getIndices();
      tris += (idx ? idx.getCount() : prim.getAttribute("POSITION").getCount()) / 3;
    }
  }
  const materials = r.listMaterials();
  const textures = r.listTextures().map((t) => ({ name: t.getName() || t.getURI() || "(embedded)", size: t.getSize() }));

  const inLight = /[\\/]light[\\/]/.test(file);
  for (const [key, scene] of Object.entries(scenes)) {
    if (key === "light" ? inLight || SHARED.test(file) : !inLight) {
      scene.tris += tris;
      scene.meshes += meshNodes;
      scene.materials += materials.length;
    }
  }
  rows.push({ name, size: kb(bytes), meshes: meshNodes, materials: materials.length, textures: textures.length, triangles: Math.round(tris) });

  if (bytes > budget.maxGlbBytes) failures.push(`${name}: ${kb(bytes)} is over ${kb(budget.maxGlbBytes)}`);
  for (const t of textures) {
    if (!t.size) continue;
    const [w, h] = t.size;
    if (Math.max(w, h) > budget.maxTexturePx) failures.push(`${name}: texture "${t.name}" is ${w}x${h}, over ${budget.maxTexturePx}px`);
  }
  for (const m of materials) {
    const bad = m.listExtensions().map((e) => e.extensionName).filter((e) => budget.forbiddenMaterialExtensions.includes(e));
    if (bad.length) failures.push(`${name}: material "${m.getName()}" uses ${bad.join(", ")} (not unlit-compatible)`);
  }
}

console.table(rows);
for (const [key, scene] of Object.entries(scenes)) {
  if (key === "light" && scene.meshes === scenes.night.meshes - 0 && !rows.some((r) => /[\\/]light[\\/]/.test(r.name))) continue; // no daylight set yet
  const tris = Math.round(scene.tris).toLocaleString("en-US");
  console.log(`${key} scene total: ${tris} triangles, ${scene.meshes} meshes, ${scene.materials} materials`);
  if (scene.tris > budget.maxSceneTriangles) failures.push(`${key} scene: ${tris} triangles, over ${budget.maxSceneTriangles.toLocaleString("en-US")}`);
  if (scene.meshes > budget.maxSceneMeshes) failures.push(`${key} scene: ${scene.meshes} meshes, over ${budget.maxSceneMeshes}`);
  if (scene.materials > budget.maxSceneMaterials) failures.push(`${key} scene: ${scene.materials} materials, over ${budget.maxSceneMaterials}`);
}

if (failures.length) {
  console.error(`\ncheck:assets FAILED (${failures.length}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("\ncheck:assets passed");
