#!/usr/bin/env node
/**
 * Inlines the server-rendered page into dist/index.html (fix.md 1.7: crawlable without JS).
 * Runs after `vite build` (client, into dist/) and `vite build --ssr` (into dist-ssr/).
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
const htmlPath = join(root, "dist", "index.html");
const ssrDir = join(root, "dist-ssr");

const { render, render404 } = await import(pathToFileURL(join(ssrDir, "entry-server.js")).href);
const appHtml = await render();
const template = readFileSync(htmlPath, "utf8");
if (!template.includes("<!--app-html-->")) throw new Error("dist/index.html has no <!--app-html--> placeholder");
if (!template.includes('<div id="root"')) throw new Error('dist/index.html has no <div id="root">');
writeFileSync(htmlPath, template.replace("<!--app-html-->", appHtml));

// 404.html: Vercel serves it for any path that doesn't exist. Same bundle; the marked root tells
// the client (src/main.tsx) to hydrate the 404 page instead of the site.
const notFoundHtml = await render404();
writeFileSync(
  join(root, "dist", "404.html"),
  template
    .replace('<div id="root"', '<div id="root" data-page="404"')
    .replace(/<title>[^<]*<\/title>/, "<title>Not found | Bhyresh BS</title>")
    // a missing page is not the home page: keep it out of the index and drop its canonical
    .replace(/<meta name="robots" content="[^"]*" \/>/, '<meta name="robots" content="noindex" />')
    .replace(/\s*<link rel="canonical" href="[^"]*" \/>/, "")
    .replace("<!--app-html-->", notFoundHtml),
);
rmSync(ssrDir, { recursive: true, force: true });
console.log(`prerendered ${(appHtml.length / 1024).toFixed(1)} KB of HTML into dist/index.html, and dist/404.html`);
