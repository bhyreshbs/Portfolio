// Usage: node measure.js <label> <executablePath> <url> [extra chrome flags...]
const { chromium } = require("playwright-core");
const fs = require("fs");
const path = require("path");

const [label, exe, url, ...flags] = process.argv.slice(2);

const INIT = () => {
  // three.js announces every WebGLRenderer it creates on this channel (meant for devtools)
  const hub = new EventTarget();
  window.__THREE_DEVTOOLS__ = hub;
  window.__renderers = [];
  hub.addEventListener("observe", (e) => {
    const r = e.detail;
    if (!r || !r.isWebGLRenderer) return;
    window.__renderers.push(r);
    r.info.autoReset = false; // the rest-AA pass calls render() many times per frame
    const render = r.render.bind(r);
    r.render = (s, c) => {
      window.__frame.renders++; if (s && s.isScene) { window.__lastScene = s; window.__lastCamera = c; }
      return render(s, c);
    };
  });

  // Count every draw call and triangle the page issues, per animation frame
  window.__frame = { calls: 0, tris: 0, renders: 0 };
  window.__log = null; // set to [] to start recording
  const wrap = (proto, name, countArg) => {
    const orig = proto[name];
    if (!orig) return;
    proto[name] = function (mode, ...a) {
      window.__frame.calls++;
      if (mode === 4) window.__frame.tris += (a[countArg] || 0) / 3 * (name.includes("Instanced") ? a[countArg + 2] || 1 : 1);
      return orig.call(this, mode, ...a);
    };
  };
  for (const P of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
    wrap(P, "drawElements", 0);
    wrap(P, "drawArrays", 1);
    wrap(P, "drawElementsInstanced", 0);
    wrap(P, "drawArraysInstanced", 1);
  }
  let last = 0;
  const tick = (now) => {
    if (window.__log && last) window.__log.push({ dt: now - last, ...window.__frame });
    window.__frame = { calls: 0, tris: 0, renders: 0 };
    for (const r of window.__renderers) r.info.reset();
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

(async () => {
  const userDataDir = fs.mkdtempSync(path.join(__dirname, "profile-"));
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    executablePath: exe,
    headless: false,
    viewport: { width: 1536, height: 864 },
    deviceScaleFactor: 1.25,
    args: ["--no-first-run", "--no-default-browser-check", ...flags],
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  const consoleMsgs = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") consoleMsgs.push(`[${m.type()}] ${m.text().slice(0, 400)}`);
  });
  page.on("pageerror", (e) => consoleMsgs.push(`[pageerror] ${String(e).slice(0, 400)}`));
  await page.addInitScript(INIT);

  const t0 = Date.now();
  await page.goto(url, { waitUntil: "load", timeout: 180000 });
  // the scene is in when the renderer has compiled programs and uploaded the models
  await page.waitForFunction(() => window.__renderers?.[0]?.info.memory.geometries > 50 && window.__renderers[0].info.programs?.length > 3, null, { timeout: 180000 });
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(7000); // intro move (2.1 s delay + 2.6 s) and the at-rest AA blend

  // A full idle-rest snapshot: nudge the mouse so one normal frame is drawn, then read info
  const snap = async () => {
    await page.mouse.move(700, 400);
    await page.mouse.move(705, 402);
    await page.waitForTimeout(120);
    return page.evaluate(() => {
      const r = window.__renderers[0];
      const gl = r.getContext();
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const canvas = r.domElement;
      return {
        unmaskedRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
        unmaskedVendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
        tier: document.documentElement.dataset.tier,
        devicePixelRatio: window.devicePixelRatio,
        rendererPixelRatio: r.getPixelRatio(),
        canvasCss: [canvas.clientWidth, canvas.clientHeight],
        drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        contextAttributes: gl.getContextAttributes(),
        msaaSamples: gl.getParameter(gl.SAMPLES),
        maxAnisotropy: r.capabilities.getMaxAnisotropy(),
        toneMapping: r.toneMapping,
        outputColorSpace: r.outputColorSpace,
        shadowMap: { enabled: r.shadowMap.enabled, type: r.shadowMap.type },
        infoMemory: { ...r.info.memory },
        infoRender: { ...r.info.render },
        programs: r.info.programs?.length,
      };
    });
  };
  const rest = await snap();

  // One frame's real cost: draw calls and triangles summed over every render() in a frame
  const frameCost = await page.evaluate(
    () =>
      new Promise((res) => {
        window.__log = [];
        window.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", clientX: 600, clientY: 300 }));
        setTimeout(() => {
          const l = window.__log;
          window.__log = null;
          res(l.filter((f) => f.renders > 0).slice(0, 5));
        }, 400);
      }),
  );

  // Scroll top to bottom over 10 s with the wheel (Lenis listens to wheel events)
  await page.evaluate(() => (window.__log = []));
  const total = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const steps = 100;
  await page.mouse.move(1100, 450);
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, total / steps);
    await page.waitForTimeout(55);
  }
  const log = await page.evaluate(() => {
    const l = window.__log;
    window.__log = null;
    return l;
  });
  const census = await page.evaluate(`(${require("./census.cjs").toString()})()`);
  const endY = await page.evaluate(() => scrollY);
  const after = await snap();
  await page.screenshot({ path: path.join(__dirname, `${label}-contact.png`) });

  // one still per camera stop, after the camera and the rest AA have settled
  const stillsDir = process.env.STILLS_DIR || __dirname;
  fs.mkdirSync(stillsDir, { recursive: true });
  const stops = await page.evaluate(() => Array.from(document.querySelectorAll('[data-stop]')).map((el, i) => ({ id: el.dataset.stop, y: i === 0 ? 0 : Math.round(el.getBoundingClientRect().top + scrollY) })));
  // wait until any smooth scroll (Lenis) has settled: a native scrollTo issued mid-glide is
  // overridden by Lenis carrying on to its own target
  const settle = () => page.evaluate(() => new Promise((res) => { let last = -1, same = 0; const t = () => { if (scrollY === last) same++; else { same = 0; last = scrollY; } if (same >= 30) res(); else requestAnimationFrame(t); }; requestAnimationFrame(t); }));
  for (const s of stops) {
    await settle();
    await page.evaluate((y) => window.scrollTo(0, y), s.y);
    await page.waitForTimeout(4500);
    await page.screenshot({ path: path.join(stillsDir, `${label}-${stops.indexOf(s)}-${s.id}.png`) });
  }

  const dts = log.map((f) => f.dt).sort((a, b) => a - b);
  const sum = dts.reduce((a, b) => a + b, 0);
  const rendered = log.filter((f) => f.renders > 0);
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const result = {
    label,
    url,
    flags,
    loadMs,
    rest,
    frameCostSample: frameCost,
    scroll: {
      scrolledPx: endY,
      scrollHeight: total,
      frames: log.length,
      seconds: +(sum / 1000).toFixed(2),
      avgFps: +((log.length / sum) * 1000).toFixed(1),
      p50ms: +dts[Math.floor(dts.length * 0.5)].toFixed(1),
      p95ms: +dts[Math.floor(dts.length * 0.95)].toFixed(1),
      p99ms: +dts[Math.floor(dts.length * 0.99)].toFixed(1),
      maxMs: +dts[dts.length - 1].toFixed(1),
      framesOver20ms: dts.filter((d) => d > 20).length,
      framesOver33ms: dts.filter((d) => d > 33.4).length,
      framesWithRender: rendered.length,
      avgDrawCallsPerRenderedFrame: +avg(rendered.map((f) => f.calls)).toFixed(0),
      maxDrawCallsPerFrame: Math.max(...rendered.map((f) => f.calls)),
      avgTrianglesPerRenderedFrame: +avg(rendered.map((f) => f.tris)).toFixed(0),
      maxTrianglesPerFrame: Math.round(Math.max(...rendered.map((f) => f.tris))),
      avgRenderCallsPerRenderedFrame: +avg(rendered.map((f) => f.renders)).toFixed(2),
    },
    afterScroll: after,
    census,
    console: consoleMsgs,
  };
  fs.writeFileSync(path.join(__dirname, `${label}.json`), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  await ctx.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
