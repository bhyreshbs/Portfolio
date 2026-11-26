import * as THREE from "three";
import { PROJECTS, type ProjectScreen } from "@/lib/content";

/*
 * The monitor's picture: the wallpaper, and under it the Work section's project screens. As the
 * camera lands on the monitor the wallpaper slides up and away inside the screen, uncovering the
 * current project; scrolling through the projects slides each new screen up from below while the
 * previous one leaves at the top. Leaving the Work stop slides the wallpaper back down. Every move
 * is timed (ease-out), so a slow frame drops frames, not progress.
 *
 * The slides happen on the GPU: every picture is its own texture, uploaded once, and a small
 * shader places them by two numbers (how far the wallpaper is up, how far a step has gone). A
 * slide costs nothing but those numbers per frame. (It used to redraw a 1280x720 canvas and send
 * all of it to the GPU again on every frame of a slide, which made the slides stutter.)
 *
 * The wallpaper (/media/wallpaper.webp, 16:9) loads with the rest of the scene. The project
 * pictures are only needed at the Work stop: they load once the scene is ready (`preload`) and are
 * uploaded to the GPU right away, so the first slide to each one doesn't stall on it.
 */

const W = 1280;
const H = 720;
const SLIDE_MS = 900; // wallpaper up or down
const STEP_MS = 650; // one project to the next

const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function load(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function imageTexture(image: TexImageSource & { width: number; height: number }) {
  const t = new THREE.Texture(image as HTMLImageElement);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Lumen's before and after, side by side on one 16:9 picture, drawn once. */
function compareTexture(before: HTMLImageElement | null, after: HTMLImageElement | null) {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0b0c0f";
  g.fillRect(0, 0, W, H);
  const pad = 56;
  const gap = 24;
  const w = (W - pad * 2 - gap) / 2;
  const h = H - pad * 2 - 40;
  const mono = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-mono").trim() || "monospace";
  ([
    [before, "input", pad],
    [after, "lumen", pad + w + gap],
  ] as const).forEach(([img, label, x]) => {
    g.fillStyle = "#16181b";
    g.fillRect(x, pad, w, h);
    if (img) {
      const s = Math.max(w / img.width, h / img.height);
      const sw = w / s;
      const sh = h / s;
      g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, pad, w, h);
    }
    g.fillStyle = "#8b919c";
    g.font = `500 22px ${mono}`;
    g.fillText(label, x, pad + h + 34);
  });
  return imageTexture(c);
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// y runs down the screen (glTF UVs run top to bottom). The wallpaper covers [0, 1] slid up by uWall;
// during a step the previous picture leaves by uStep * uDir while the current one follows it in.
const FRAGMENT = /* glsl */ `
uniform sampler2D uWallpaper;
uniform sampler2D uPrev;
uniform sampler2D uCur;
uniform float uHasPrev;
uniform float uHasCur;
uniform float uWall;
uniform float uStep;
uniform float uDir;
uniform float uStepping;
varying vec2 vUv;

const vec3 BG = vec3(0.0034, 0.0037, 0.0048); // #0b0c0f, linear

vec3 picture(sampler2D tex, float has, vec2 uv) {
  if (has < 0.5 || uv.y < 0.0 || uv.y > 1.0) return BG;
  return texture2D(tex, vec2(uv.x, 1.0 - uv.y)).rgb; // images load bottom row first
}

void main() {
  vec2 uv = vUv;
  vec3 col;
  if (uStepping > 0.5) {
    float off = uStep * uDir;
    float yPrev = uv.y + off;
    col = (yPrev >= 0.0 && yPrev <= 1.0) ? picture(uPrev, uHasPrev, vec2(uv.x, yPrev)) : picture(uCur, uHasCur, vec2(uv.x, uv.y - uDir + off));
  } else {
    col = picture(uCur, uHasCur, uv);
  }
  // the wallpaper on top, slid up; a soft shade just under its bottom edge while it moves
  float yWall = uv.y + uWall;
  if (yWall <= 1.0) col = texture2D(uWallpaper, vec2(uv.x, 1.0 - yWall)).rgb;
  else if (uWall > 0.0 && uWall < 1.0) col *= mix(0.55, 1.0, smoothstep(0.0, 0.035, yWall - 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export class MonitorPicture {
  readonly material: THREE.ShaderMaterial;
  private textures = new Map<number, THREE.Texture>();
  private blank = new THREE.Texture();
  private preloaded = false;
  private gl: THREE.WebGLRenderer | null = null;
  private dirtyBind = false;

  // wallpaper: 0 covers the screen, 1 has slid all the way up
  private wall = 0;
  private wallFrom = 0;
  private wallTo = 0;
  private wallAt = 0;
  // projects: `shown` is on screen; during a step `prev` leaves while `shown` arrives
  private shown = 0;
  private prev = -1;
  private stepAt = 0;
  private dir = 1;

  constructor(wallpaper: HTMLImageElement) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uWallpaper: { value: imageTexture(wallpaper) },
        uPrev: { value: this.blank },
        uCur: { value: this.blank },
        uHasPrev: { value: 0 },
        uHasCur: { value: 0 },
        uWall: { value: 0 },
        uStep: { value: 0 },
        uDir: { value: 1 },
        uStepping: { value: 0 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      toneMapped: false,
    });
  }

  /** Starts loading the project pictures (once; after the scene is ready) and uploads each as it comes. */
  preload(gl: THREE.WebGLRenderer) {
    if (this.preloaded) return;
    this.preloaded = true;
    this.gl = gl;
    PROJECTS.forEach((p, i) => {
      if (p.screen) void this.loadScreen(i, p.screen);
    });
  }

  private async loadScreen(i: number, s: ProjectScreen) {
    let tex: THREE.Texture | null = null;
    if (s.kind === "image") {
      const img = await load(s.src);
      if (img) tex = imageTexture(img);
    } else {
      const [before, after] = await Promise.all([load(s.before), load(s.after)]);
      await document.fonts?.ready;
      tex = compareTexture(before, after);
    }
    if (!tex) return;
    // upload now, while nothing is moving, instead of on the first frame it is shown
    this.gl?.initTexture(tex);
    this.textures.set(i, tex);
    this.bind();
    this.dirtyBind = true; // shows at once if it is the project on screen
  }

  private bind() {
    const u = this.material.uniforms;
    const cur = this.textures.get(this.shown);
    const prev = this.prev >= 0 ? this.textures.get(this.prev) : undefined;
    u.uCur.value = cur ?? this.blank;
    u.uHasCur.value = cur ? 1 : 0;
    u.uPrev.value = prev ?? this.blank;
    u.uHasPrev.value = prev ? 1 : 0;
  }

  /** Called every frame: `open` while the camera is on the monitor, `index` the current project. Returns true while it changed. */
  update(now: number, open: boolean, index: number): boolean {
    const u = this.material.uniforms;
    let changed = false;

    // wallpaper: start a slide when the target flips
    const target = open ? 1 : 0;
    if (target !== this.wallTo) {
      this.wallFrom = this.wall;
      this.wallTo = target;
      this.wallAt = now;
    }
    if (this.wall !== this.wallTo) {
      const k = clamp01((now - this.wallAt) / (SLIDE_MS * Math.max(0.35, Math.abs(this.wallTo - this.wallFrom))));
      this.wall = k >= 1 ? this.wallTo : this.wallFrom + (this.wallTo - this.wallFrom) * easeOut(k);
      u.uWall.value = this.wall;
      changed = true;
    }

    // projects: a new index starts a step (behind the wallpaper it just switches)
    if (index !== this.shown) {
      this.dir = index > this.shown ? 1 : -1;
      this.prev = this.wall > 0.02 ? this.shown : -1;
      this.shown = index;
      this.stepAt = now;
      u.uDir.value = this.dir;
      this.bind();
      changed = true;
    }
    if (this.prev >= 0) {
      const step = clamp01((now - this.stepAt) / STEP_MS);
      u.uStep.value = easeOut(step);
      u.uStepping.value = step < 1 ? 1 : 0;
      if (step >= 1) {
        this.prev = -1;
        this.bind();
      }
      changed = true;
    }
    if (this.dirtyBind) {
      this.dirtyBind = false;
      changed = this.wall > 0 || changed;
    }
    return changed;
  }

  dispose() {
    this.material.dispose();
    (this.material.uniforms.uWallpaper.value as THREE.Texture).dispose();
    this.textures.forEach((t) => t.dispose());
    this.blank.dispose();
  }
}
