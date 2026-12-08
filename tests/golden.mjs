// Pit Click 1 (old app, in Chrome) and the new engine (in Node) must give identical results for every setup.
import { chromium } from "playwright";
import * as E from "../app/src/engine.js";
import { SCENARIOS, REPORT } from "./scenarios.mjs";
const OLD = process.argv[2] || new URL("../v1/index.html", import.meta.url).pathname;
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.goto("file://" + OLD); await page.waitForTimeout(800);
const names = Object.keys(E).filter(n => !["use", "current", "onNotice"].includes(n));
let bad = 0;
for (const [name, code] of Object.entries(SCENARIOS)){
  const old = await page.evaluate(({ code, REPORT }) => { localStorage.clear(); makeDemo(); new Function(code)(); return eval(REPORT); }, { code, REPORT });
  const d = E.makeDemo(); E.use(d.project, d.track);
  const S = d.project;
  new Function(...names, "S", code)(...names.map(n => E[n]), S);
  const neu = new Function(...names, "S", "return " + REPORT)(...names.map(n => E[n]), S);
  const a = JSON.parse(old), b = JSON.parse(neu);
  const diffs = Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  if (diffs.length) bad++;
  console.log(`${diffs.length ? "DIFF" : "same"}  ${name}${diffs.length ? "  -> " + diffs.join(", ") : ""}  (${a.cues.length} cues, ${a.chunks.length} chunks)`);
}
await browser.close();
console.log(bad ? `${bad} setups differ` : "All setups identical");
process.exit(bad ? 1 : 0);
