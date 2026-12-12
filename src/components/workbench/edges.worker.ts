import { BufferAttribute, BufferGeometry, EdgesGeometry } from "three";

/*
 * Edge lines for the build intro (construct.ts), off the main thread: the baked meshes add up to
 * ~290k triangles, and finding their creases froze the page for a moment when done inline.
 * In: each mesh's world-space positions (and index). Out: one line-segment position array.
 */
export type EdgeJob = { parts: { position: Float32Array; index: Uint32Array | null }[]; angle: number };

self.onmessage = (e: MessageEvent<EdgeJob>) => {
  const outs = e.data.parts.map(({ position, index }) => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(position, 3));
    if (index) g.setIndex(new BufferAttribute(index, 1));
    return new EdgesGeometry(g, e.data.angle).getAttribute("position").array as Float32Array;
  });
  const out = new Float32Array(outs.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of outs) {
    out.set(a, at);
    at += a.length;
  }
  (self as unknown as Worker).postMessage(out, [out.buffer]);
};
