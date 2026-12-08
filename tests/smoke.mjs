import { chromium } from "playwright";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const errs = []; p.on("pageerror", e => errs.push("PAGEERR " + e.message + "\n" + e.stack)); p.on("console", m => { if (m.type() === "error") errs.push("CONSOLE " + m.text()); });
await p.goto("file://" + process.cwd() + "/dist/index.html");
await p.waitForTimeout(1200);
await p.screenshot({ path: "/tmp/shots/main.png" });
// pick the Vamp part, set safety, set times
await p.click('.pb[data-i="2"]'); await p.waitForTimeout(200);
await p.click('#insp [data-m="safety"]'); await p.waitForTimeout(200);
await p.click('#insp [data-a="rep"][data-d="1"]'); await p.waitForTimeout(200);
await p.screenshot({ path: "/tmp/shots/safety.png" });
// play, GO
await p.keyboard.press("Space"); await p.waitForTimeout(1500); await p.keyboard.press("g"); await p.waitForTimeout(500);
await p.screenshot({ path: "/tmp/shots/playing.png" });
await p.keyboard.press("Space");
// undo
await p.keyboard.press("Meta+z"); await p.keyboard.press("Control+z"); await p.waitForTimeout(200);
// export menu
await p.click("#exportBtn"); await p.waitForTimeout(300);
await p.screenshot({ path: "/tmp/shots/export.png" });
const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 20000 }).catch(e => null), p.click("#crBtn")]);
if (dl){ await dl.saveAs("/tmp/shots/" + dl.suggestedFilename()); console.log("downloaded", dl.suggestedFilename()); } else console.log("no download");
await p.waitForTimeout(500);
const [dl2] = await Promise.all([p.waitForEvent("download", { timeout: 20000 }).catch(e => null), (async () => { await p.click("#exportBtn"); await p.click("#qlabBtn"); })()]);
if (dl2){ await dl2.saveAs("/tmp/shots/" + dl2.suggestedFilename()); console.log("downloaded", dl2.suggestedFilename()); }
// more panel
await p.click('.pb[data-i="0"]'); await p.click("#insp summary"); await p.waitForTimeout(200);
await p.screenshot({ path: "/tmp/shots/more.png" });
console.log(errs.join("\n") || "no errors");
await b.close();
