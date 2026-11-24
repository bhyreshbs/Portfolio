const { chromium } = require("playwright-core");
const [exe, ...urls] = process.argv.slice(2);
(async () => {
  for (const url of urls) {
    const ctx = await chromium.launchPersistentContext(require("fs").mkdtempSync(__dirname + "/prof-"), { executablePath: exe, headless: false, viewport: { width: 1536, height: 864 }, deviceScaleFactor: 1.25 });
    const p = ctx.pages()[0];
    await p.addInitScript(() => {
      const hub = new EventTarget(); window.__THREE_DEVTOOLS__ = hub;
      hub.addEventListener("observe", (e) => { const r = e.detail; if (!r?.isWebGLRenderer) return; const render = r.render.bind(r); r.render = (s, c) => { if (s?.isScene) window.__cam = c; return render(s, c); }; });
    });
    await p.goto(url); await p.waitForFunction(() => window.__cam, null, { timeout: 60000 }); await p.waitForTimeout(6000);
    const stops = await p.evaluate(() => Array.from(document.querySelectorAll("[data-stop]")).map((el, i) => ({ id: el.dataset.stop, y: i === 0 ? 0 : Math.round(el.getBoundingClientRect().top + scrollY) })));
    await p.mouse.move(768, 432);
    const out = [];
    for (const s of stops) {
      await p.evaluate((y) => window.scrollTo(0, y), s.y);
      await p.waitForTimeout(4500);
      out.push(await p.evaluate((id) => { const c = window.__cam.position; return `${id.padEnd(8)} scrollY=${scrollY} cam=(${c.x.toFixed(4)}, ${c.y.toFixed(4)}, ${c.z.toFixed(4)}) tier=${document.documentElement.dataset.tier}`; }, s.id));
    }
    console.log(url, "\n  " + out.join("\n  "));
    await ctx.close();
  }
})();
