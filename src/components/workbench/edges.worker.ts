import { BufferAttribute, BufferGeometry, EdgesGeometry } from "three";

/*
 * Edge lines for the build intro (construct.tsx), off the main thread: the baked meshes add up to
 * ~290k triangles, and finding their creases froze the page for a moment when done inline.
 * In: each mesh's world-space positions (and index). Out: one line-segment position array.
 *
 * The lines are thinned on the way: a segment whose ends land on the same few-millimetre grid
 * points as another's is dropped (the eased edges of the slats and the sign come in close pairs,
 * which drew as one shimmering double line), and so are segments too short to read.
 */
export type EdgeJob = { parts: { position: Float32Array; index: Uint32Array | null }[]; angle: number };

/** Grid (m) for spotting duplicate segments */
const SNAP = 0.006;
/** Shortest segment kept (m) */
const MIN_LEN = 0.004;

self.onmessage = (e: MessageEvent<EdgeJob>) => {
  const seen = new Set<string>();
  const kept: number[] = [];
  const key = (x: number, y: number, z: number) => `${Math.round(x / SNAP)},${Math.round(y / SNAP)},${Math.round(z / SNAP)}`;
  for (const { position, index } of e.data.parts) {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(position, 3));
    if (index) g.setIndex(new BufferAttribute(index, 1));
    const a = new EdgesGeometry(g, e.data.angle).getAttribute("position").array as Float32Array;
    for (let i = 0; i < a.length; i += 6) {
      const dx = a[i + 3] - a[i];
      const dy = a[i + 4] - a[i + 1];
      const dz = a[i + 5] - a[i + 2];
      if (dx * dx + dy * dy + dz * dz < MIN_LEN * MIN_LEN) continue;
      const p = key(a[i], a[i + 1], a[i + 2]);
      const q = key(a[i + 3], a[i + 4], a[i + 5]);
      const k = p < q ? `${p}|${q}` : `${q}|${p}`;
      if (seen.has(k)) continue;
      seen.add(k);
      for (let j = 0; j < 6; j++) kept.push(a[i + j]);
    }
  }
  const out = Float32Array.from(kept);
  (self as unknown as Worker).postMessage(out, [out.buffer]);
};
