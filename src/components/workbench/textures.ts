import * as THREE from "three";

/**
 * Procedural textures for the Workbench, drawn on 2D canvases at load time.
 * Seeded, so every visit draws exactly the same desk.
 */

export function rng(seed: number) {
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

/** Polaroid caption strip. */
export function captionTexture() {
  return canvasTexture(512, 128, (g, w, h) => {
    g.fillStyle = "#f4f1ea";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#2b2a3a";
    g.font = "italic 46px Georgia, serif";
    g.fillText("Fig. 1", 34, h / 2 + 16);
  });
}

/**
 * Back of the polaroid: photo paper with notes in blue ink. Returns the texture and a draw
 * function, so it can be redrawn once the handwriting font (--font-hand) has loaded.
 */
export function polaroidBackTexture() {
  const c = document.createElement("canvas");
  c.width = 704; // 88 × 107 mm at 8 px per mm
  c.height = 856;
  const g = c.getContext("2d")!;
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  const draw = (hand: string) => {
    const w = c.width;
    const h = c.height;
    const r = rng(11);
    g.fillStyle = "#ece6da";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      g.fillStyle = `rgba(90,70,50,${0.02 + r() * 0.04})`;
      g.fillRect(r() * w, r() * h, 1.5, 1.5);
    }
    // printed mark
    g.fillStyle = "rgba(70,60,50,0.4)";
    g.font = "500 22px Consolas, ui-monospace, monospace";
    g.fillText("Fig. 1", 56, h - 48);

    const ink = "#24418f";
    g.save();
    g.translate(62, 0);
    g.rotate(-0.035);
    g.fillStyle = ink;
    g.strokeStyle = ink;
    g.lineCap = "round";

    g.font = `92px ${hand}`;
    g.fillText("Bhyresh BS", 0, 178);
    // wavy underline
    g.lineWidth = 4;
    g.beginPath();
    for (let x = 0; x <= 380; x += 6) g.lineTo(x, 202 + Math.sin(x * 0.06) * 4);
    g.stroke();

    g.font = `64px ${hand}`;
    g.fillText("B.Tech,", 0, 312);
    const bt = g.measureText("B.Tech, ").width + 14;
    g.fillText("AI & ML", bt, 312);
    // loose circle around "AI & ML"
    const aw = g.measureText("AI & ML").width;
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(bt + aw / 2, 292, aw / 2 + 22, 44, -0.05, 0.3, Math.PI * 2.15);
    g.stroke();

    g.font = `58px ${hand}`;
    g.fillText("builds things where", 0, 412);
    g.fillText("ML, engineering &", 0, 480);
    g.fillText("design meet", 0, 548);
    // little arrow pointing at the last line
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(330, 590);
    g.quadraticCurveTo(380, 600, 400, 560);
    g.moveTo(388, 566);
    g.lineTo(400, 556);
    g.lineTo(404, 572);
    g.stroke();

    g.font = `52px ${hand}`;
    g.fillText("10 repos · 4 live demos", 0, 668);
    g.restore();
    texture.needsUpdate = true;
  };

  draw("cursive");
  return { texture, draw };
}
