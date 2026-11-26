import * as THREE from "three";

/**
 * Procedural textures for the Workbench, drawn on 2D canvases at load time.
 * Seeded, so every visit draws exactly the same desk.
 */

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

function canvasTexture(w: number, h: number, draw: Draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Monitor wallpaper: a desert at sunset, layered ridges fading into haze. */
export function wallpaperTexture() {
  return canvasTexture(1600, 900, (g, w, h) => {
    const r = rng(3);
    const sky = g.createLinearGradient(0, 0, 0, h * 0.72);
    sky.addColorStop(0, "#1b2944");
    sky.addColorStop(0.45, "#5f7699");
    sky.addColorStop(0.8, "#e9ad78");
    sky.addColorStop(1, "#ffd9a4");
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    // sun and its haze
    const sx = w * 0.64;
    const sy = h * 0.66;
    const haze = g.createRadialGradient(sx, sy, 10, sx, sy, 420);
    haze.addColorStop(0, "rgba(255,240,210,0.95)");
    haze.addColorStop(0.15, "rgba(255,214,160,0.55)");
    haze.addColorStop(1, "rgba(255,190,130,0)");
    g.fillStyle = haze;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#fff6e6";
    g.beginPath();
    g.arc(sx, sy, 34, 0, Math.PI * 2);
    g.fill();

    // ridges, far to near
    const ridges: [string, number, number, number][] = [
      ["rgba(126,128,150,0.85)", 0.62, 40, 0.004],
      ["rgba(92,90,108,0.92)", 0.68, 55, 0.006],
      ["#4a4148", 0.75, 45, 0.009],
      ["#2e2524", 0.84, 30, 0.012],
    ];
    for (const [color, base, amp, freq] of ridges) {
      const phase = r() * 10;
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += 8) {
        const y = h * base - Math.abs(Math.sin(x * freq + phase)) * amp - Math.sin(x * freq * 2.7 + phase) * amp * 0.35;
        g.lineTo(x, y);
      }
      g.lineTo(w, h);
      g.fill();
    }
  });
}

/** One line of terminal output. */
export interface TermLine {
  text: string;
  color: string;
}

const MONO = "Consolas, ui-monospace, monospace";
const TERM = {
  bg: "#0d0e10",
  bar: "#16181b",
  dim: "#8b919c",
  text: "#e6e8ec",
  prompt: "#7ee0a1",
  amber: "#e8b46a",
};

/**
 * The laptop's screen: a live terminal. `idle()` shows a session mid-flow; `run()` draws a
 * command being typed and its output appearing line by line (the Skills stop drives it).
 */
export function terminalScreen() {
  const c = document.createElement("canvas");
  c.width = 1280;
  c.height = 800;
  const g = c.getContext("2d")!;
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const w = c.width;
  const h = c.height;

  const frame = (title: string) => {
    g.fillStyle = TERM.bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = TERM.bar;
    g.fillRect(0, 0, w, 44);
    g.fillStyle = TERM.dim;
    g.font = `18px ${MONO}`;
    g.fillText(title, 24, 29);
  };

  const idle = () => {
    frame("bhyresh@workbench: ~/dev/my-app");
    const lines: [string, string][] = [
      [TERM.prompt, "$ npm run dev"],
      ["#c9ccd3", "  VITE v8.3.8  ready in 412 ms"],
      ["#c9ccd3", "  ➜  Local:   http://localhost:3000/"],
      [TERM.prompt, "  ✓ scene ready"],
      ["#c9ccd3", ""],
      [TERM.prompt, "$ python train.py --model graph-risk"],
      ["#c9ccd3", "  epoch 18/20   loss 0.0412   auc 0.962"],
      ["#c9ccd3", "  epoch 19/20   loss 0.0398   auc 0.964"],
      ["#c9ccd3", "  epoch 20/20   loss 0.0391   auc 0.965"],
      [TERM.amber, "  saved checkpoint  models/graph-risk-v3.pt"],
      ["#c9ccd3", ""],
      [TERM.prompt, "$ git commit -m \"workbench: desk setup\""],
      ["#c9ccd3", "  [main 4f2c1e9] workbench: desk setup"],
      ["#c9ccd3", "   6 files changed, 412 insertions(+)"],
      ["#c9ccd3", ""],
      [TERM.prompt, "$ ▍"],
    ];
    g.font = `22px ${MONO}`;
    lines.forEach(([color, text], i) => {
      g.fillStyle = color;
      g.fillText(text, 28, 96 + i * 40);
    });
    texture.needsUpdate = true;
  };

  /** `typed` characters of the command, then the first `shown` output lines. */
  const run = (command: string, typed: number, output: TermLine[], shown: number) => {
    frame("bhyresh@workbench: ~/skills");
    const x = 40;
    let y = 112;
    const lh = 46;
    g.font = `30px ${MONO}`;
    g.fillStyle = TERM.prompt;
    g.fillText("$", x, y);
    g.fillStyle = TERM.text;
    const cmd = command.slice(0, typed);
    g.fillText(cmd, x + 34, y);
    const done = typed >= command.length;
    if (!done || shown >= output.length) {
      // block cursor: after the command while typing, on the next prompt once finished
      if (!done) {
        g.fillStyle = TERM.prompt;
        g.fillRect(x + 34 + g.measureText(cmd).width + 4, y - 24, 16, 30);
      }
    }
    y += lh + 8;
    if (done) {
      for (let i = 0; i < shown; i++) {
        g.fillStyle = output[i].color;
        g.fillText(output[i].text, x, y);
        y += lh;
      }
      if (shown >= output.length) {
        y += 8;
        g.fillStyle = TERM.prompt;
        g.fillText("$", x, y);
        g.fillRect(x + 34, y - 24, 16, 30);
      }
    }
    texture.needsUpdate = true;
  };

  idle();
  return { texture, idle, run };
}

/** Terminal colours, for building output lines. */
export const TERM_COLORS = TERM;

// ───────────────────────────── Handwriting tablet ─────────────────────────────

/*
 * The tablet's page: ruled paper that the stylus writes the visitor's feedback onto, as they
 * type it. Every character they type appears, in order, top to bottom: spaces and line breaks
 * included (a run of spaces is a run of gaps, Enter starts a new line). Text that outgrows the
 * page scrolls up, the way a notes app does.
 */
const HAND_W = 1280;
const HAND_H = 907; // the display is 0.2736 × 0.1938 m
const HAND = { size: 66, lineH: 76, left: 104, right: 84, firstBaseline: 112, bottomPad: 70 };
const INK = "#10183a";

interface HandGlyph {
  ch: string;
  x: number;
  y: number; // baseline, before scrolling
  w: number;
}
interface HandLayout {
  glyphs: HandGlyph[];
  /** Where the pen sits after n characters have been written (n = 0 … glyphs.length) */
  caret: { x: number; y: number; line: number }[];
  lines: number;
}

const lineY = (line: number) => HAND.firstBaseline + line * HAND.lineH;

/** Place every character. Whole words wrap; spaces and line breaks are kept exactly as typed. */
function layoutHand(g: CanvasRenderingContext2D, chars: string[]): HandLayout {
  const maxX = HAND_W - HAND.right;
  const glyphs: HandGlyph[] = [];
  const caret: HandLayout["caret"] = [{ x: HAND.left, y: lineY(0), line: 0 }];
  let x = HAND.left;
  let line = 0;
  const space = g.measureText(" ").width;
  const put = (ch: string, w: number, gx: number) => {
    glyphs.push({ ch, x: gx, y: lineY(line), w });
    caret.push({ x: gx + w, y: lineY(line), line });
  };
  let i = 0;
  while (i < chars.length) {
    const c = chars[i];
    if (c === "\n") {
      glyphs.push({ ch: c, x, y: lineY(line), w: 0 });
      line++;
      x = HAND.left;
      caret.push({ x, y: lineY(line), line });
      i++;
    } else if (c === " " || c === "\t") {
      const w = c === "\t" ? space * 4 : space;
      put(c, w, x); // trailing spaces may run past the margin: they are only a gap
      x += w;
      i++;
    } else {
      let j = i;
      while (j < chars.length && chars[j] !== " " && chars[j] !== "\t" && chars[j] !== "\n") j++;
      const word = chars.slice(i, j);
      if (x + g.measureText(word.join("")).width > maxX && x > HAND.left) {
        line++; // the whole word goes to the next line
        x = HAND.left;
      }
      // positions come from prefix widths, so kerning between letters is kept; a word wider than
      // the page is broken where it runs out
      let ox = x;
      let from = 0;
      for (let k = 0; k < word.length; k++) {
        let start = g.measureText(word.slice(from, k).join("")).width;
        let end = g.measureText(word.slice(from, k + 1).join("")).width;
        if (ox + end > maxX && k > from) {
          line++;
          ox = HAND.left;
          from = k;
          start = 0;
          end = g.measureText(word[k]).width;
        }
        put(word[k], end - start, ox + start);
      }
      x = ox + g.measureText(word.slice(from).join("")).width;
      i = j;
    }
  }
  return { glyphs, caret, lines: line + 1 };
}

// A small deterministic wobble per character, so the writing reads as a hand, not a font
const wobble = (i: number) => {
  const h = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return h - Math.floor(h) - 0.5; // -0.5 … 0.5
};

export function handwritingScreen() {
  const c = document.createElement("canvas");
  c.width = HAND_W;
  c.height = HAND_H;
  const g = c.getContext("2d")!;
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  // the blank page (paper, grain, ruled lines), drawn once
  const paper = document.createElement("canvas");
  paper.width = HAND_W;
  paper.height = HAND_H;
  {
    const p = paper.getContext("2d")!;
    const r = rng(21);
    p.fillStyle = "#ebe5d6";
    p.fillRect(0, 0, HAND_W, HAND_H);
    for (let i = 0; i < 9000; i++) {
      p.fillStyle = `rgba(90,75,55,${0.015 + r() * 0.03})`;
      p.fillRect(r() * HAND_W, r() * HAND_H, 1.5, 1.5);
    }
  }

  let chars: string[] = [];
  let layoutFor = "";
  let layoutFont = "";
  let layout: HandLayout = { glyphs: [], caret: [{ x: HAND.left, y: lineY(0), line: 0 }], lines: 1 };
  let scroll = 0; // pixels the page has been moved up

  /**
   * Draw the page with the first `shown` characters of `text` written. Returns where the pen
   * nib is on the canvas (pixels) and whether the page is still scrolling.
   */
  const draw = (text: string, shown: number, family: string, dt: number, repaint = true) => {
    const font = `${HAND.size}px ${family}`;
    g.font = font;
    if (text !== layoutFor || font !== layoutFont) {
      chars = Array.from(text);
      layout = layoutHand(g, chars);
      layoutFor = text;
      layoutFont = font;
    }
    const n = Math.max(0, Math.min(layout.glyphs.length, shown));
    const whole = Math.floor(n);
    const tip = layout.caret[whole];
    const part = n - whole;

    // keep the pen's line on the page: scroll up when it passes the bottom
    const visibleBottom = HAND_H - HAND.bottomPad;
    const wanted = Math.max(0, tip.y + HAND.lineH * 0.35 - visibleBottom);
    const before = scroll;
    scroll += (wanted - scroll) * (1 - Math.exp(-Math.min(dt, 0.05) * 9));
    if (Math.abs(wanted - scroll) < 0.3) scroll = wanted;

    const x = tip.x + (layout.glyphs[whole] ? layout.glyphs[whole].w * part : 0);
    const out = { x, y: tip.y - scroll, scrolling: Math.abs(scroll - before) > 0.05 || scroll !== wanted, length: layout.glyphs.length };
    if (!repaint) return out;

    g.clearRect(0, 0, HAND_W, HAND_H);
    g.drawImage(paper, 0, 0);
    g.save();
    // ruled lines and the margin rule scroll with the writing
    g.strokeStyle = "rgba(50,65,120,0.16)";
    g.lineWidth = 2;
    const first = Math.max(0, Math.floor((scroll - 20) / HAND.lineH));
    for (let l = first; lineY(l) + 14 - scroll < HAND_H; l++) {
      const y = lineY(l) + 14 - scroll;
      g.beginPath();
      g.moveTo(40, y);
      g.lineTo(HAND_W - 40, y);
      g.stroke();
    }
    g.strokeStyle = "rgba(190,70,70,0.28)";
    g.beginPath();
    g.moveTo(HAND.left - 28, 0);
    g.lineTo(HAND.left - 28, HAND_H);
    g.stroke();

    g.font = font;
    g.fillStyle = INK;
    g.strokeStyle = INK;
    g.lineWidth = 1.8;
    g.lineJoin = "round";
    g.textBaseline = "alphabetic";
    for (let k = 0; k < whole + (part > 0 ? 1 : 0) && k < layout.glyphs.length; k++) {
      const gl = layout.glyphs[k];
      if (gl.ch === "\n" || gl.ch === " " || gl.ch === "\t") continue;
      const y = gl.y - scroll;
      if (y < -HAND.lineH || y > HAND_H + HAND.lineH) continue;
      g.save();
      g.translate(gl.x + gl.w / 2, y + wobble(k) * 3.2);
      g.rotate(wobble(k + 977) * 0.06);
      if (k === whole) {
        // the character being written right now: ink runs left to right across it
        g.beginPath();
        g.rect(-gl.w / 2 - 4, -HAND.size, (gl.w + 8) * part, HAND.size * 1.6);
        g.clip();
      }
      g.textAlign = "center";
      g.fillText(gl.ch, 0, 0);
      g.strokeText(gl.ch, 0, 0); // a touch of weight: Caveat is thin at this size
      g.restore();
    }
    g.restore();
    texture.needsUpdate = true;

    return out;
  };

  /** How many characters the page holds for this text (what `shown` counts up to). */
  const length = (text: string) => Array.from(text).length;

  return { texture, draw, length, size: { w: HAND_W, h: HAND_H } };
}
