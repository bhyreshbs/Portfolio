module.exports = () => {
  const r = window.__renderers[0];
  const scene = window.__lastScene, camera = window.__lastCamera;
  const gl = r.getContext();
  const out = { meshes: 0, visibleMeshes: 0, castShadow: 0, receiveShadow: 0, sceneTriangles: 0, lights: {}, shadowLights: [], materialTypes: {}, transmission: [], transparent: [], doubleSided: 0, uniqueMaterials: 0, textures: [], instanced: 0 };
  const mats = new Set(), texs = new Set();
  scene.traverse((o) => {
    if (o.isLight) {
      out.lights[o.type] = (out.lights[o.type] || 0) + 1;
      if (o.castShadow) out.shadowLights.push(`${o.type} ${o.shadow.mapSize.x}x${o.shadow.mapSize.y}`);
    }
    if (!o.isMesh) return;
    out.meshes++;
    if (o.isInstancedMesh) out.instanced++;
    let vis = true; for (let p = o; p; p = p.parent) if (!p.visible) vis = false;
    if (vis) out.visibleMeshes++;
    if (o.castShadow) out.castShadow++;
    if (o.receiveShadow) out.receiveShadow++;
    const g = o.geometry; out.sceneTriangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    for (const m of [].concat(o.material)) {
      if (mats.has(m)) continue; mats.add(m);
      out.materialTypes[m.type] = (out.materialTypes[m.type] || 0) + 1;
      if (m.transmission > 0) out.transmission.push(m.name || m.uuid.slice(0, 6));
      if (m.transparent) out.transparent.push(m.name || m.type);
      if (m.side === 2) out.doubleSided++;
      for (const k of ["map", "emissiveMap", "normalMap", "roughnessMap"]) if (m[k]) texs.add(m[k]);
    }
  });
  out.uniqueMaterials = mats.size;
  out.sceneTriangles = Math.round(out.sceneTriangles);
  for (const t of texs) out.textures.push({ name: t.name || t.constructor.name, size: t.image ? `${t.image.width}x${t.image.height}` : "?", mipmaps: t.generateMipmaps, minFilter: t.minFilter, anisotropy: t.anisotropy, colorSpace: t.colorSpace });

  // GPU-synced benchmark: average ms for one full render() at the current pose
  const px = new Uint8Array(4);
  const bench = (n = 40) => {
    r.setRenderTarget(null);
    r.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t = performance.now();
    for (let i = 0; i < n; i++) { r.shadowMap.needsUpdate = true; r.render(scene, camera); }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return +((performance.now() - t) / n).toFixed(2);
  };
  const auto = r.shadowMap.autoUpdate;
  out.benchMs = {};
  out.benchMs.full = bench();
  const pr = r.getPixelRatio();
  r.setPixelRatio(1); out.benchMs.pixelRatio1 = bench(); r.setPixelRatio(pr);
  r.shadowMap.autoUpdate = false; const bench2 = (n = 40) => { r.render(scene, camera); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); const t = performance.now(); for (let i=0;i<n;i++) r.render(scene, camera); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); return +((performance.now()-t)/n).toFixed(2); };
  out.benchMs.noShadowRedraw = bench2();
  r.shadowMap.autoUpdate = auto;
  // with the controller's transmission turned off (skips the transmission pre-pass)
  const tm = []; scene.traverse((o) => o.isMesh && [].concat(o.material).forEach((m) => m.transmission > 0 && (tm.push([m, m.transmission]), (m.transmission = 0))));
  if (tm.length) { out.benchMs.noTransmission = bench(); tm.forEach(([m, v]) => (m.transmission = v)); }
  return out;
};
