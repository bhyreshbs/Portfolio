const { chromium } = require("playwright-core");
const fs = require("fs");
const RTX = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const IRIS = `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1248/chrome-win64/chrome.exe`;
const URL = process.argv[2] || "http://localhost:3100/";
const only = process.argv[3];
const log = (ok, msg) => console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);

// times (ms since navigation) of: scene ready (canvas fades in), preloader gone, hero text visible
const MARKS = () => {
  window.__t = {};
  const t0 = performance.now();
  let sawPre = false;
  new MutationObserver(() => {
    const now = Math.round(performance.now() - t0);
    if (!window.__t.ready && document.querySelector(".transition-opacity.opacity-100")) window.__t.ready = now;
    const pre = [...document.querySelectorAll("span")].some((x) => x.textContent === "INITIALIZING SEQUENCE...");
    if (pre) sawPre = true;
    if (sawPre && !pre && !window.__t.revealed) window.__t.revealed = now;
    if (!window.__t.preloaderSeen && pre) window.__t.preloaderSeen = now;
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  // first time the hero's role line becomes visible
  const poll = () => {
    const p = [...document.querySelectorAll("#hero p")].find((x) => x.textContent.includes("machine learning engineer"));
    if (p && !window.__t.heroVisible && parseFloat(getComputedStyle(p).opacity) > 0.05) window.__t.heroVisible = Math.round(performance.now() - t0);
    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
};

async function session(exe, opts = {}) {
  const dir = fs.mkdtempSync(__dirname + "/prof-");
  const ctx = await chromium.launchPersistentContext(dir, { executablePath: exe, headless: false, viewport: { width: 1536, height: 864 }, deviceScaleFactor: 1.25 });
  const page = ctx.pages()[0];
  const msgs = [];
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && msgs.push(`[${m.type()}] ${m.text().slice(0, 200)}`));
  page.on("pageerror", (e) => msgs.push(`[pageerror] ${e}`));
  await page.addInitScript(MARKS);
  if (opts.cpu) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: opts.cpu });
  }
  if (opts.slowGlb) await page.route("**/*.glb", async (route) => { await new Promise((r) => setTimeout(r, opts.slowGlb)); await route.continue(); });
  if (opts.storage) await page.addInitScript((kv) => { if (!sessionStorage.getItem("__seeded")) { for (const [k, v] of Object.entries(kv.local || {})) localStorage.setItem(k, v); for (const [k, v] of Object.entries(kv.session || {})) sessionStorage.setItem(k, v); sessionStorage.setItem("__seeded", "1"); } }, opts.storage);
  return { ctx, page, msgs };
}
const marks = (page) => page.evaluate(() => window.__t);
const tier = (page) => page.evaluate(() => document.documentElement.dataset.tier);
const want = (name) => !only || only.split(",").includes(name);

(async () => {
  if (want("A")) {
    const { ctx, page, msgs } = await session(RTX);
    await page.goto(URL);
    await page.waitForFunction(() => window.__t.revealed && window.__t.heroVisible, null, { timeout: 30000 });
    const t = await marks(page);
    log(t.ready < t.revealed, `A first visit: ready ${t.ready} ms -> preloader gone ${t.revealed} ms (exit ${t.revealed - t.ready} ms); preloader shown for ${t.revealed - (t.preloaderSeen ?? 0)} ms`);
    log(t.heroVisible > t.revealed, `A hero text appears after the reveal (${t.heroVisible} ms, +${t.heroVisible - t.revealed} ms)`);
    log(msgs.length === 0, `A console errors/warnings: ${msgs.length} ${msgs.join(" | ")}`);
    await ctx.close();
  }
  if (want("B")) {
    const { ctx, page } = await session(RTX, { slowGlb: 12000 });
    await page.goto(URL);
    await page.waitForFunction(() => window.__t.revealed, null, { timeout: 30000 });
    const t1 = await marks(page);
    log(t1.revealed >= 7900 && t1.revealed < 9800 && !t1.ready, `B slow network (models held 12 s): preloader gone at ${t1.revealed} ms, scene not ready yet (${t1.ready ?? "pending"})`);
    await page.waitForFunction(() => window.__t.ready, null, { timeout: 40000 });
    log(true, `B the scene still fades in once ready (${(await marks(page)).ready} ms)`);
    await ctx.close();
  }
  if (want("C")) {
    const { ctx, page } = await session(RTX, { storage: { session: { hasVisited: "true" } } });
    await page.goto(URL);
    await page.waitForFunction(() => window.__t.ready && window.__t.heroVisible, null, { timeout: 30000 });
    const t = await marks(page);
    log(!t.preloaderSeen || t.preloaderSeen < 50, `C repeat visit: no preloader after hydration (seen: ${t.preloaderSeen ?? "never"}), hero text at ${t.heroVisible} ms, scene fades in at ${t.ready} ms`);
    await ctx.close();
  }
  if (want("D")) {
    const { ctx, page } = await session(IRIS, { cpu: 4 });
    await page.goto(URL);
    await page.waitForFunction(() => window.__t.ready, null, { timeout: 90000 });
    const at = [];
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(5000);
      at.push(await tier(page));
    }
    const stored = await page.evaluate(() => localStorage.getItem("perf-auto"));
    log(at.every((x) => x === "mid"), `D Iris Xe, 4x CPU throttle, fresh profile: tier every 5 s for 30 s after ready = ${at.join(", ")} (stored ${stored})`);
    await ctx.close();
  }
  if (want("E")) {
    const { ctx, page } = await session(IRIS, { storage: { local: { "perf-auto": `low|${Date.now()}` } } });
    await page.goto(URL);
    await page.waitForFunction(() => window.__t.ready, null, { timeout: 60000 });
    const t = await tier(page);
    const stored = await page.evaluate(() => localStorage.getItem("perf-auto"));
    log(t === "mid", `E stale demotion in the old "tier|time" format ("low"): re-detected -> ${t} (stored ${stored})`);
    await ctx.close();
  }
  if (want("F")) {
    const { ctx, page } = await session(IRIS, { storage: { local: { "perf-auto": `low|${Date.now()}|medium` } } });
    await page.goto(URL);
    await page.waitForFunction(() => window.__t.ready, null, { timeout: 60000 });
    const start = await tier(page);
    // keep the scene drawing: wheel-scroll down and up for ~12 s
    await page.mouse.move(1100, 450);
    await page.waitForTimeout(1600);
    for (let i = 0; i < 220; i++) {
      await page.mouse.wheel(0, i % 110 < 55 ? 60 : -60);
      await page.waitForTimeout(50);
    }
    const end = await tier(page);
    const stored = await page.evaluate(() => localStorage.getItem("perf-auto"));
    log(start === "lite" && end === "mid", `F stored downgrade "low" with cap "medium": starts ${start}, after smooth drawing -> ${end} (stored ${stored})`);
    await ctx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
