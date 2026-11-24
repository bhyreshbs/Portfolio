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

const { render } = await import(pathToFileURL(join(ssrDir, "entry-server.js")).href);
const appHtml = await render();
const template = readFileSync(htmlPath, "utf8");
if (!template.includes("<!--app-html-->")) throw new Error("dist/index.html has no <!--app-html--> placeholder");
writeFileSync(htmlPath, template.replace("<!--app-html-->", appHtml));
rmSync(ssrDir, { recursive: true, force: true });
console.log(`prerendered ${(appHtml.length / 1024).toFixed(1)} KB of HTML into dist/index.html`);
