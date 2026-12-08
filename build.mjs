// Builds Pit Click 2 into one self-contained file, dist/index.html (web and desktop app).
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const out = await build({ entryPoints: ["app/src/main.js"], bundle: true, format: "iife", minify: process.argv.includes("--min"), write: false, target: ["chrome100", "safari15", "firefox100"] });
const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = readFileSync("app/index.html", "utf8").replace('<script type="module" src="./src/main.js"></script>', () => `<script>\n${js}</script>`);
mkdirSync("dist", { recursive: true });
writeFileSync("dist/index.html", html);
writeFileSync("index.html", html);   // the published page (GitHub Pages) and the desktop app's source
console.log(`dist/index.html  ${(html.length / 1024).toFixed(0)} KB`);
