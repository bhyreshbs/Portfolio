const { chromium } = require("playwright-core");
const fs = require("fs");
const exe = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const url = process.argv[2];
const log = (ok, msg) => console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
(async () => {
  const dir = fs.mkdtempSync(__dirname + "/prof-");
  const ctx = await chromium.launchPersistentContext(dir, { executablePath: exe, headless: false, viewport: { width: 1536, height: 864 }, deviceScaleFactor: 1.25 });
  const p = ctx.pages()[0];
  const msgs = [];
  p.on("console", (m) => (m.type() === "error" || m.type() === "warning") && msgs.push(`[${m.type()}] ${m.text().slice(0, 300)}`));
  p.on("pageerror", (e) => msgs.push(`[pageerror] ${e}`));
  await p.addInitScript(() => {
    const hub = new EventTarget(); window.__THREE_DEVTOOLS__ = hub;
    hub.addEventListener("observe", (e) => { const r = e.detail; if (!r?.isWebGLRenderer) return; const render = r.render.bind(r); r.render = (s, c) => { if (s?.isScene) window.__cam = c; return render(s, c); }; });
  });
  await p.goto(url);
  await p.waitForFunction(() => window.__cam, null, { timeout: 90000 });
  await p.waitForTimeout(5000);

  // fonts
  const fonts = await p.evaluate(() => [getComputedStyle(document.body).fontFamily, getComputedStyle(document.querySelector("h1, h2")).fontFamily, document.fonts.check("16px 'Geist Variable'")]);
  log(fonts[0].includes("Geist") && fonts[1].includes("Instrument") && fonts[2], `fonts: body=${fonts[0]} | heading=${fonts[1]} | geist loaded=${fonts[2]}`);
  log(await p.evaluate(() => document.documentElement.classList.contains("lenis")), "Lenis smooth scrolling active on the high tier");

  // theme toggle + persistence
  await p.click('button[aria-label^="Switch to"]');
  await p.waitForTimeout(400);
  const t1 = await p.evaluate(() => [document.documentElement.className, localStorage.getItem("theme"), getComputedStyle(document.documentElement).colorScheme]);
  log(t1[0].includes("light") && t1[1] === "light", `theme toggle -> class "${t1[0]}", stored "${t1[1]}", color-scheme ${t1[2]}`);
  await p.reload();
  const t2 = await p.evaluate(() => document.documentElement.className);
  log(t2.includes("light"), `theme persists across reload (class "${t2}")`);
  await p.waitForFunction(() => window.__cam, null, { timeout: 90000 });
  await p.waitForTimeout(3000);
  await p.click('button[aria-label^="Switch to"]');
  await p.waitForTimeout(300);
  log(await p.evaluate(() => document.documentElement.classList.contains("dark") && localStorage.getItem("theme") === "dark"), "theme toggles back to dark");

  // rail navigation goes through Lenis and the camera follows
  await p.click('nav[aria-label="Scenes"] a[href="#skills"]');
  await p.waitForTimeout(4500);
  const nav = await p.evaluate(() => { const el = document.querySelector('[data-stop="skills"]'); const c = window.__cam.position; return [Math.round(scrollY), Math.round(el.getBoundingClientRect().top + scrollY), c.x.toFixed(3), c.y.toFixed(3), c.z.toFixed(3)]; });
  log(Math.abs(nav[0] - nav[1]) < 4 && nav[4] === "0.402", `rail -> Skills: scrollY ${nav[0]} (anchor ${nav[1]}), camera z ${nav[4]} (pose 0.402)`);

  // skills flag: panel and store update together
  const before = await p.evaluate(() => document.querySelector('[role="radio"][aria-checked="true"]')?.textContent);
  const target = await p.evaluate(() => Array.from(document.querySelectorAll('[role="radio"]')).map((b) => b.textContent).find((t) => !t.includes("all")));
  await p.click(`[role="radio"]:has-text("${target}")`);
  await p.waitForTimeout(300);
  const after = await p.evaluate(() => [document.querySelector('[role="radio"][aria-checked="true"]')?.textContent, document.body.innerText.includes("skills --")]);
  log(after[0] === target, `skills flag: "${before}" -> "${after[0]}"`);

  console.log(`console errors/warnings: ${msgs.length}`);
  msgs.forEach((m) => console.log("   " + m));
  await ctx.close();

  // reduced motion: low tier, native scroll, camera still follows the scroll
  const ctx2 = await chromium.launchPersistentContext(fs.mkdtempSync(__dirname + "/prof-"), { executablePath: exe, headless: false, viewport: { width: 1536, height: 864 }, reducedMotion: "reduce" });
  const q = ctx2.pages()[0];
  const msgs2 = [];
  q.on("console", (m) => (m.type() === "error" || m.type() === "warning") && msgs2.push(`[${m.type()}] ${m.text().slice(0, 300)}`));
  await q.addInitScript(() => {
    const hub = new EventTarget(); window.__THREE_DEVTOOLS__ = hub;
    hub.addEventListener("observe", (e) => { const r = e.detail; if (!r?.isWebGLRenderer) return; const render = r.render.bind(r); r.render = (s, c) => { if (s?.isScene) window.__cam = c; return render(s, c); }; });
  });
  await q.goto(url);
  await q.waitForFunction(() => window.__cam, null, { timeout: 90000 });
  await q.waitForTimeout(3000);
  const rm = await q.evaluate(() => [document.documentElement.dataset.tier, document.documentElement.classList.contains("lenis")]);
  await q.evaluate(() => window.scrollTo(0, document.querySelector('[data-stop="work"]').getBoundingClientRect().top + scrollY));
  await q.waitForTimeout(1500);
  const camz = await q.evaluate(() => window.__cam.position.z.toFixed(3));
  log(rm[0] === "lite" && !rm[1] && camz === "1.000", `reduced motion: tier ${rm[0]}, lenis ${rm[1]}, camera at Work z=${camz} (pose 1.000)`);
  console.log(`console errors/warnings (reduced motion): ${msgs2.length}`);
  msgs2.forEach((m) => console.log("   " + m));
  await ctx2.close();
})().catch((e) => { console.error(e); process.exit(1); });
