// End-to-end check of the Pit Click 2 screen: songs, editing, playback, GO, and every export.
import { chromium } from "playwright";
import { writeFileSync, mkdirSync } from "node:fs";
mkdirSync("/tmp/pc2e2e", { recursive: true });
function wav(name, bpm, secs, first){
  const sr = 44100, n = sr * secs, d = new Int16Array(n), bd = 60 / bpm;
  for (let t = first; t < secs; t += bd){ const i0 = Math.round(t * sr); for (let k = 0; k < 2000 && i0 + k < n; k++) d[i0 + k] = Math.round(20000 * Math.sin(2 * Math.PI * 880 * k / sr) * Math.exp(-k / 300)); }
  const b = Buffer.alloc(44 + n * 2); b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  Buffer.from(d.buffer).copy(b, 44); writeFileSync(name, b); return name;
}
const A1 = wav("/tmp/pc2e2e/Opening.wav", 120, 24, 0.5), A2 = wav("/tmp/pc2e2e/Finale.wav", 96, 20, 0.25);
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const errs = []; p.on("pageerror", e => errs.push("PAGEERR " + e.message + "\n" + e.stack)); p.on("console", m => { if (m.type() === "error") errs.push("CONSOLE " + m.text()); });
const toast = () => p.textContent("#toast");
const shot = n => p.screenshot({ path: `/tmp/pc2e2e/${n}.png` });
await p.goto("file://" + process.cwd() + "/dist/index.html"); await p.waitForTimeout(800);
await p.setInputFiles("#fileIn", [A1, A2]); await p.waitForTimeout(2500);
console.log("after add:", await toast());
console.log("songs:", await p.$$eval("#songs li .nm", l => l.map(x => x.textContent)));
await p.click("#songs li:nth-child(1)"); await p.waitForTimeout(1200);
console.log("title:", await p.textContent("#songTitle"), "| tempo:", await p.inputValue('#insp [data-f="bpm"]'));
await shot("song1");
// split at a playhead position by clicking the wave at ~40% then S
const box = await p.$eval("#tl", el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
await p.mouse.click(box.x + box.w * 0.45, box.y + 200); await p.keyboard.press("s"); await p.waitForTimeout(300);
console.log("split:", await toast(), "| parts:", await p.$$eval(".pb[data-i]", l => l.length));
// make part 2 a vamp till GO
await p.click('.pb[data-i="1"]'); await p.click('#insp [data-m="vamp"]'); await p.waitForTimeout(200);
console.log("summary:", await p.textContent("#insp .summary"));
// a second vamp in the same cue: split B again and make the last part a vamp too
await p.mouse.click(box.x + box.w * 0.8, box.y + 200); await p.keyboard.press("s"); await p.waitForTimeout(300);
await p.click('.pb[data-i="2"]'); await p.click('#insp [data-m="vamp"]'); await p.waitForTimeout(200); await p.click('.pb[data-i="1"]'); await p.click('#insp [data-m="vamp"]'); await p.waitForTimeout(200);
console.log("parts now:", await p.$$eval(".pb[data-i] .sb", l => l.map(x => x.textContent)));
// change tempo of part 1 and undo
await p.click('.pb[data-i="0"]'); await p.fill('#insp [data-f="bpm"]', "121"); await p.keyboard.press("Tab"); await p.waitForTimeout(200);
console.log("tempo now", await p.inputValue('#insp [data-f="bpm"]')); await p.keyboard.press("Control+z"); await p.waitForTimeout(200);
console.log("after undo", await p.inputValue('#insp [data-f="bpm"]'));
// time signature picker
await p.click('#insp [data-f="sig"]'); await p.waitForTimeout(150); console.log("sig pop open:", await p.isVisible("#sigPop"));
await p.click('#sigPop [data-sig="3/4"]'); await p.waitForTimeout(200); console.log("sig:", await p.inputValue('#insp [data-f="sig"]'));
await p.click("#homeBtn"); await p.keyboard.press("Control+z");
// drag part 1 after part 2
const pb = await p.$eval('.pb[data-i="0"]', el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
const pb2 = await p.$eval('.pb[data-i="1"]', el => { const r = el.getBoundingClientRect(); return { x: r.right - 5, y: r.top + r.height / 2 }; });
await p.mouse.move(pb.x, pb.y); await p.mouse.down(); await p.mouse.move(pb.x + 30, pb.y, { steps: 3 }); await p.mouse.move(pb2.x, pb2.y, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(200);
console.log("order:", await p.$$eval(".pb[data-i] .mk", l => l.map(x => x.textContent)));
await p.click("#homeBtn"); await p.keyboard.press("Control+z"); await p.waitForTimeout(200);
console.log("order after undo:", await p.$$eval(".pb[data-i] .mk", l => l.map(x => x.textContent)));
// play to the vamp, press GO
await p.click("#homeBtn"); await p.keyboard.press("Space"); await p.waitForTimeout(12000);
console.log("LCD:", await p.textContent("#lcdPart"), "|", await p.textContent("#lcdStatus"));
await p.keyboard.press("g"); await p.waitForTimeout(300); console.log("after GO:", await p.textContent("#lcdStatus")); await shot("playing");
await p.keyboard.press("Space");
// flow song 1 into song 2
await p.click("#songs li:nth-child(1) .flow");
// exports
async function dl(fn){ const [d] = await Promise.all([p.waitForEvent("download", { timeout: 30000 }).catch(() => null), fn()]); if (!d) return "none"; const f = "/tmp/pc2e2e/" + d.suggestedFilename(); await d.saveAs(f); return d.suggestedFilename(); }
console.log("QLab song:", await dl(async () => { await p.click("#exportBtn"); await p.click("#qlabBtn"); }));
console.log("CR song:", await dl(async () => { await p.click("#exportBtn"); await p.click("#crBtn"); }));
console.log("QLab show:", await dl(async () => { await p.click("#exportBtn"); await p.click("#qlabShowBtn"); }));
console.log("CR show:", await dl(async () => { await p.click("#exportBtn"); await p.click("#crShowBtn"); }), "|", await toast());
console.log("files:", await dl(async () => { await p.click("#exportBtn"); await p.check("#exMidi"); await p.click("#filesBtn"); }));
await p.click("#exportBtn"); await p.waitForTimeout(200); await shot("export"); await p.keyboard.press("Escape");
await p.click("#moreBtn"); await p.waitForTimeout(200); await shot("more"); await p.keyboard.press("Escape");
// reload: does the show come back?
await p.reload(); await p.waitForTimeout(2500);
console.log("after reload:", await p.textContent("#songTitle"), "| parts:", await p.$$eval(".pb[data-i] .mk", l => l.map(x => x.textContent)), "| modes", await p.$$eval(".pb[data-i] .sb", l => l.map(x => x.textContent)));
await shot("reloaded");
console.log(errs.join("\n") || "no errors");
await b.close();
