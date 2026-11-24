// Usage: node trace.js <label> <exe> <url> [cpuThrottle]
// Records a Chrome performance trace of: load -> scene ready -> wheel-scroll top to bottom,
// then lists the longest main-thread tasks and what ran inside them.
const { chromium } = require("playwright-core");
const fs = require("fs");
const path = require("path");
const [label, exe, url, throttle = "1"] = process.argv.slice(2);

(async () => {
  const browser = await chromium.launch({ executablePath: exe, headless: false });
  const ctx = await browser.newContext({ viewport: { width: 1536, height: 864 }, deviceScaleFactor: 1.25 });
  const page = await ctx.newPage();
  if (throttle !== "1") {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(throttle) });
  }
  await page.addInitScript(() => {
    const hub = new EventTarget();
    window.__THREE_DEVTOOLS__ = hub;
    hub.addEventListener("observe", (e) => e.detail?.isWebGLRenderer && (window.__r = e.detail));
    // marks: scene ready (canvas wrapper fades in) and page revealed (preloader removed)
    let readyMarked = false, revealMarked = false, sawPreloader = false;
    new MutationObserver(() => {
      if (!readyMarked && document.querySelector(".transition-opacity.opacity-100")) { readyMarked = true; performance.mark("ready"); }
      const pre = [...document.querySelectorAll("span")].some((x) => x.textContent === "INITIALIZING SEQUENCE...");
      if (pre) sawPreloader = true;
      if (sawPreloader && !pre && !revealMarked) { revealMarked = true; performance.mark("revealed"); }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  });
  const traceFile = path.join(__dirname, `${label}.trace.json`);
  await browser.startTracing(page, {
    path: traceFile,
    categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "v8.execute", "blink.user_timing", "gpu", "disabled-by-default-devtools.timeline.frame"],
  });
  await page.goto(url);
  await page.waitForFunction(() => window.__r && window.__r.info.programs?.length > 3, null, { timeout: 120000 });
  await page.waitForTimeout(6000);
  await page.evaluate(() => performance.mark("scroll-start"));
  const total = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  await page.mouse.move(1100, 450);
  for (let i = 0; i < 100; i++) {
    await page.mouse.wheel(0, total / 100);
    await page.waitForTimeout(55);
  }
  await page.waitForTimeout(1500);
  await page.evaluate(() => performance.mark("scroll-end"));
  await browser.stopTracing();
  await browser.close();

  const { traceEvents } = JSON.parse(fs.readFileSync(traceFile, "utf8"));
  // the renderer main thread of the page
  const names = traceEvents.filter((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain");
  const mark = (n) => traceEvents.find((e) => e.name === n && e.cat?.includes("blink.user_timing"));
  const s0 = mark("scroll-start"), s1 = mark("scroll-end");
  const main = names.find((n) => s0 && n.pid === s0.pid) ?? names[0];
  const onMain = traceEvents.filter((e) => e.pid === main.pid && e.tid === main.tid && e.ph === "X");
  const tasks = onMain.filter((e) => e.name === "RunTask" && e.dur > 0);
  const inScroll = (e) => !s0 || (e.ts >= s0.ts && e.ts <= s1.ts);
  const describe = (t) => {
    const kids = onMain.filter((e) => e !== t && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur && e.dur > 1000);
    const agg = {};
    for (const k of kids) {
      const d = k.args?.data ?? {};
      const key = k.name + (d.url ? ` ${d.url.split("/").pop()}:${d.lineNumber ?? ""}` : "") + (d.functionName ? ` ${d.functionName}` : "") + (d.type ? ` (${d.type})` : "");
      agg[key] = Math.max(agg[key] ?? 0, k.dur);
    }
    return Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `      ${(v / 1000).toFixed(1).padStart(6)} ms  ${k}`).join("\n");
  };
  const rdy = mark("ready"), rev = mark("revealed");
  if (rdy) {
    const before = tasks.filter((t) => t.ts < rdy.ts && t.dur > 50000);
    const exitPhase = tasks.filter((t) => t.ts >= rdy.ts && (!rev || t.ts <= rev.ts) && t.dur > 16700);
    console.log(`
== ${label}: ready -> revealed took ${rev ? ((rev.ts - rdy.ts) / 1000).toFixed(0) + " ms" : "?"}`);
    console.log(`   tasks > 50 ms before ready (under a still preloader): ${before.map((t) => (t.dur / 1000).toFixed(0) + " ms").join(", ") || "none"}`);
    console.log(`   tasks > 16.7 ms between ready and reveal (preloader sliding): ${exitPhase.map((t) => (t.dur / 1000).toFixed(0) + " ms").join(", ") || "none"}`);
  } else console.log("(no ready mark found)");
  for (const [title, set] of [["DURING SCROLL", tasks.filter(inScroll)], ["WHOLE RUN (load included)", tasks]]) {
    const top = [...set].sort((a, b) => b.dur - a.dur).slice(0, title.startsWith("DURING") ? 5 : 3);
    console.log(`\n== ${label}: longest main-thread tasks, ${title} (${set.length} tasks, ${set.filter((t) => t.dur > 50000).length} over 50 ms)`);
    for (const t of top) console.log(`  ${(t.dur / 1000).toFixed(1)} ms at +${((t.ts - (s0?.ts ?? t.ts)) / 1e6).toFixed(2)} s\n${describe(t)}`);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
