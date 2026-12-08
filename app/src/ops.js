// Every edit the interface can make, ported from Pit Click 1 (map view and show view merged into one set).
// Each one goes through mut(), so it gets an undo point, keep-in-place anchoring, a save and a redraw.
import * as E from "./engine.js";
import { A, hooks, mut, tl, srcAtRT, entById, invalidate } from "./app.js";

const toast = m => hooks.toast(m);
const S = () => A.S;
const newEnt = sec => ({ id: E.uid(), kind: "sec", sec, repeat: 1, open: false, skipStart: 0, skipEnd: 0 });
const entOfSec = id => S().arr.find(e => e.kind === "sec" && e.sec === id);
const selectSec = id => { const e = entOfSec(id); if (e) A.sel = e.id; };
export const secName = s => s.name || "section " + s.label;

/* ---------- where things are ---------- */
// the playhead as a time in the recording (null over click-only bars)
export function srcPlayhead(){ return srcAtRT(A.playhead); }

/* ---------- moving a section's start ---------- */
// a written beat, whatever the feel
function beatLen(s){ return E.barDur(s) / E.barClicks({ ...s, clickOn: E.isCompound(s.num, s.den) ? "groups" : "all" }).filter(x => x[1] !== "sub").length; }
export function nudge(s, k){
  const d = k === "beat" ? beatLen(s) : k === "-beat" ? -beatLen(s) : +k;
  E.computeSrc(); const i = S().sections.indexOf(s), t = Math.max(0, s.start + d);
  mut(() => { if (i === 0) S().offset = +t.toFixed(4); else s.nudge = (s.nudge || 0) + (t - s.start) * 1000; E.pin(s.id, t); });
}
export function moveAll(d){
  E.computeSrc();
  if (S().offset + d < 0) return toast("Bar 1 is already at the very start of the track.");
  mut(() => { S().sections.forEach(x => E.pin(x.id, x.start + d)); S().offset = S().offset + d; });
}
export function startSecAt(s, t){
  if (t == null){ toast("The playhead isn't on track audio. Move it first."); return; }
  mut(() => {
    E.computeSrc(); const i = S().sections.indexOf(s);
    if (i === 0) S().offset = Math.max(0, t); else s.nudge = (s.nudge || 0) + (t - s.start) * 1000;
    E.pin(s.id, Math.max(0, t));
  });
  toast(`${s.label} now starts at ${E.fmtT2(t)}${E.anchored() ? ". Nothing else moved." : ""}`);
}
export function setStart(s, v){
  const t = E.parseTime(v); if (t == null){ toast("Type a time like 1:23.45 or 83.45"); hooks.render(); return; }
  mut(() => { E.computeSrc(); const k = S().sections.indexOf(s); if (k === 0){ S().offset = Math.max(0, t); E.pin(s.id, S().offset); } else { s.nudge = (s.nudge || 0) + (t - s.start) * 1000; E.pin(s.id, t); } });
}

/* ---------- section fields ---------- */
export function setSec(s, f, v){
  mut(() => {
    if (f === "label") s.label = String(v).trim() || E.nextLabel();
    else if (f === "name") s.name = v;
    else if (f === "bars"){ s.bars = E.clamp(Math.round(+v || 1), 1, 9999); if (s.rampBars > s.bars) s.rampBars = s.bars; }
    else if (["sig", "groups", "unit", "clickOn", "bpm"].includes(f)){ if (!E.editMeter(s, f, v)) return; }
    else if (f === "rampTo"){ s.rampTo = v === "" ? 0 : E.clamp(+v || 0, 10, 600); if (s.rampTo && !s.rampBars) s.rampBars = Math.min(2, s.bars); }
    else if (f === "rampBars"){ s.rampBars = v === "" ? 0 : E.clamp(Math.round(+v || 1), 1, s.bars); }
    else if (f === "mute") s.mute = !!v;
  });
}
export function tempoX(s, up){ mut(() => s.bpm = E.clamp(up ? s.bpm * 2 : s.bpm / 2, 10, 600)); toast(`${s.label}: ${E.tempoTxt(s)}`); }

/* ---------- line up and detect ---------- */
export async function lineUp(s){
  if (!A.track || A.track.demo && !A.track.ch) return;
  await hooks.busy("Lining up " + secName(s) + "…");
  let f = null; try { f = E.fitSection(s, A.fitTempo !== false); } catch(e){ f = null; }
  hooks.busy("");
  if (!f || f.conf < 1.35) return toast(`Couldn't find clear enough hits in ${s.name || s.label} to line up to. Nudge it by ear instead.`);
  const before = E.tempoTxt(s);
  mut(() => E.applyFit(s, f));
  const ms = Math.round(f.d * 1000);
  toast(`${s.name || s.label}: moved ${Math.abs(ms)} ms ${ms >= 0 ? "later" : "earlier"}${E.tempoTxt(s) !== before ? ", tempo now " + E.tempoTxt(s) : ""}. Nothing else moved.`);
}
export async function lineUpAll(){
  if (!A.track || !S().sections.length) return;
  await hooks.busy("Lining up every section…");
  const fits = []; try { E.computeSrc(); for (const s of S().sections) fits.push([s, E.fitSection(s, A.fitTempo !== false)]); } catch(e){}
  hooks.busy("");
  const ok = fits.filter(([, f]) => f && f.conf >= 1.35);
  if (!ok.length) return toast("Couldn't find clear hits to line up to. Nudge sections by ear instead.");
  mut(() => { for (const [s, f] of ok) E.applyFit(s, f); });
  const skipped = fits.length - ok.length;
  toast(`Lined up ${ok.length} section${ok.length > 1 ? "s" : ""}${skipped ? `; ${skipped} had no clear hits and were left alone` : ""}. Undo puts them back.`);
}
export async function detectSection(s){
  E.computeSrc(); const i = S().sections.indexOf(s), nx = S().sections[i + 1];
  const t1 = nx ? Math.min(s.end, nx.start) : Math.min(s.end, A.track.dur);
  if (t1 - s.start < 4) return toast("That section is too short to detect. Tap along instead.");
  await hooks.busy("Finding the tempo…"); const r = E.detectTempo(Math.max(0, s.start), t1); hooks.busy("");
  if (!r) return toast("Couldn't find a steady beat in " + s.label + ".");
  // the detected pulse may be any level (8ths, beats, bars); pick the multiple closest to the current marking
  let best = r.bpm, bd = Infinity;
  for (const f of [1/4, 1/3, 1/2, 2/3, 1, 1.5, 2, 3, 4]){ const v = r.bpm * f; const d = Math.abs(Math.log(v / s.bpm)); if (d < bd){ bd = d; best = v; } }
  best = Math.abs(best - Math.round(best)) < 0.05 ? Math.round(best) : Math.round(best * 100) / 100;
  mut(() => s.bpm = best); toast(`${s.label}: ${E.tempoTxt(s)}`);
}
export async function detectAll(){
  if (!A.track) return;
  await hooks.busy("Finding the tempo…");
  let r = null; try { r = E.detectTempo(0, A.track.dur); } catch(e){ r = null; }
  hooks.busy("");
  const bpm = r ? r.bpm : 120, bd = 60 / bpm;
  let first = 0;
  if (r){ first = r.beat + Math.ceil((r.firstOnset - r.beat - 0.06) / bd) * bd; if (first < 0) first += bd; }
  const bars = Math.max(1, Math.floor((A.track.dur - first) / (bd * 4) + 0.25));
  mut(() => {
    E.unpin(); S().offset = +first.toFixed(4);
    S().sections = [E.normMeter({ id: E.uid(), label: "A", name: "From the top", bars, bpm, num: 4, den: 4, unit: "4", nudge: 0, mute: false })];
    S().arr = E.defaultArr(); A.sel = S().arr[0].id;
  }, { free: true });
  if (r) toast(`Found ♩ = ${E.fmtBpm(bpm)}. If it's double or half, use ×2 or ÷2. Then line up bar 1 and split at each change.`);
  else toast("Couldn't hear a steady beat, so it's set to ♩ = 120 in 4/4. Type the tempo, or tap along with T.");
}

/* ---------- split, add, merge, delete ---------- */
export function splitAtPlayhead(){
  const t = srcPlayhead(); if (t == null) return toast("Move the playhead onto track audio first.");
  E.computeSrc();
  const s = S().sections.find(x => t >= x.start && t < x.end); if (!s) return toast("The playhead isn't inside a section.");
  const tm = E.timeMap(s, s.bars); let k = 0, bd = Infinity;
  for (let b = 0; b <= s.bars; b++){ const d = Math.abs(tm.barT[b] - (t - s.start)); if (d < bd){ bd = d; k = b; } }
  if (k <= 0 || k >= s.bars) return toast("Move the playhead nearer a bar line inside the section.");
  const rb = E.hasRamp(s) ? E.clamp(Math.round(s.rampBars || s.bars), 1, s.bars) : 0;
  if (rb && k > s.bars - rb) return toast(`That's inside ${s.label}'s ${s.rampTo < s.bpm ? "rit." : "accel."}. Split before it starts, or shorten the ramp first.`);
  const L = E.nextLabel(); let selId = null;
  mut(() => {
    const n = { id: E.uid(), label: L, name: s.name ? s.name + " (cont.)" : "", bars: s.bars - k, ...E.meterOf(s), groups: s.groups.slice(), nudge: 0, mute: s.mute };
    s.bars = k; s.rampTo = 0; s.rampBars = 0;   // any ramp stays with the later half
    S().sections.splice(S().sections.indexOf(s) + 1, 0, n);
    const out = [];
    for (const e of S().arr){
      if (e.kind === "sec" && e.sec === s.id){
        const a = { ...e, id: E.uid(), repeat: 1, open: false, skipStart: Math.min(e.skipStart || 0, k), skipEnd: 0 };
        const b = { ...e, id: E.uid(), sec: n.id, repeat: 1, open: false, skipStart: Math.max(0, (e.skipStart || 0) - k), skipEnd: Math.min(e.skipEnd || 0, n.bars) };
        if (k - a.skipStart > 0) out.push(a); if (n.bars - b.skipStart - b.skipEnd > 0){ out.push(b); if (!selId) selId = b.id; }
      } else out.push(e);
    }
    S().arr = out; if (selId) A.sel = selId;
  });
  toast(`Split ${s.label} at bar ${k + 1} of the section. New section ${L}.`);
}
function addEntNear(s, n, where){
  const out = []; let placed = false; const ne = newEnt(n.id);
  for (const e of S().arr){
    if (!placed && e.kind === "sec" && e.sec === s.id){ if (where === "above") out.push(ne, e); else out.push(e, ne); placed = true; }
    else out.push(e);
  }
  if (!placed) out.push(ne);
  S().arr = out; A.sel = ne.id;
}
// Add a 1-bar section next to s. It uses up any unmapped audio first (before bar 1, or a hold),
// so music that was already lined up stays put; only if there isn't room do later sections move later.
export function insertSection(s, where){
  if (!E.anchored()) return insertSectionFlow(s, where);
  E.computeSrc(); const i = S().sections.indexOf(s), nm = secName(s);
  const proto = E.steady(E.hasRamp(s) && where === "below" ? { ...s, bpm: s.rampTo } : s);
  const n = E.normMeter({ id: E.uid(), label: E.nextLabel(), name: where === "above" && i === 0 ? "Pickup" : "", bars: 1, ...proto, nudge: 0, mute: s.mute });
  n.groups = s.groups.slice();
  const d = E.timeMap(n, 1).dur;
  let msg = "";
  if (where === "above"){
    const at = s.start - d, prev = S().sections[i - 1];
    if (!prev && at < -1e-3) return toast("There's no audio before bar 1 to add a bar into.");
    if (prev && at < prev.end - 1e-3){
      if (prev.bars < 2) return toast(`There's no room before ${s.label}: ${prev.label} is only one bar.`);
      if (E.hasRamp(prev)) return toast(`There's no room before ${s.label}, and ${prev.label} ends in a rit./accel. Shorten ${prev.label} first.`);
      msg = ` The bar came off the end of ${prev.name || "the previous section"}.`;
      mut(() => { prev.bars -= 1; S().sections.splice(i, 0, n); E.pin(n.id, prev.start + E.timeMap(prev, prev.bars).dur); addEntNear(s, n, "above"); });
    } else {
      mut(() => { if (i === 0) n.pre = true; S().sections.splice(i, 0, n); E.pin(n.id, Math.max(0, at)); addEntNear(s, n, "above"); });
    }
  } else {
    const at = s.end, nx = S().sections[i + 1];
    if (nx && nx.start < at + d - 1e-3){
      if (nx.start > at + 1e-3) return toast(`There's less than a bar of space after ${s.label}. Shorten something or move ${nx.label} first.`);
      if (nx.bars < 2) return toast(`There's no room after ${s.label}: ${nx.label} is only one bar.`);
      msg = ` The bar came off the start of ${nx.name || "the next section"}.`;
      const nb = E.timeMap(E.steady(nx), 1).dur;
      mut(() => { nx.bars -= 1; S().sections.splice(i + 1, 0, n); E.pin(n.id, at); E.pin(nx.id, nx.start + nb); addEntNear(s, n, "below"); });
    } else {
      mut(() => { S().sections.splice(i + 1, 0, n); E.pin(n.id, at); addEntNear(s, n, "below"); });
    }
  }
  toast(`Added a bar ${where === "above" ? "before" : "after"} ${nm}.${msg} Nothing else moved.`);
}
function insertSectionFlow(s, where){
  E.computeSrc(); const i = S().sections.indexOf(s);
  if (where === "above" && i === 0 && s.pre && !E.hasRamp(s)){
    const d = E.timeMap(E.steady(s), 1).dur;
    if (S().offset < d - 1e-3) return toast("There's no more audio before bar 1 to add a bar into.");
    mut(() => { s.bars += 1; S().offset = +(S().offset - d).toFixed(4); });
    return toast(`${s.label} is now ${s.bars} bars.`);
  }
  const n = E.normMeter({ id: E.uid(), label: E.nextLabel(), name: where === "above" && i === 0 ? "Pickup" : "", bars: 1, ...E.steady(E.hasRamp(s) && where === "below" ? { ...s, bpm: s.rampTo } : s), nudge: 0, mute: s.mute });
  n.groups = s.groups.slice();
  const d = E.timeMap(n, 1).dur;
  mut(() => {
    if (where === "above" && i === 0){ const use = Math.min(Math.max(0, S().offset), d); S().offset = +(S().offset - use).toFixed(4); n.pre = true; S().sections.unshift(n); }
    else { const at = where === "above" ? i : i + 1, nx = S().sections[at]; if (nx){ const gap = (nx.nudge || 0) / 1000; if (gap > 0) nx.nudge = (gap - Math.min(gap, d)) * 1000; } S().sections.splice(at, 0, n); }
    addEntNear(s, n, where);
  });
  toast(`Added a bar ${where === "above" ? "before" : "after"} ${s.label}. Later sections moved with it.`);
}
export function canMerge(s){ const i = S().sections.indexOf(s); return i >= 0 && i < S().sections.length - 1; }
export function mergeNext(s){
  const i = S().sections.indexOf(s), n = S().sections[i + 1]; if (!n) return;
  if (E.hasRamp(s)){ toast(`${s.label} has a ${s.rampTo < s.bpm ? "rit." : "accel."} at its end, so it can't merge with ${n.label}.`); return; }
  if (Math.abs(E.barDur(n) - E.barDur(s)) > 1e-6 || E.sigTxt(n) !== E.sigTxt(s) || n.unit !== s.unit || n.clickOn !== s.clickOn){ toast(`${s.label} and ${n.label} have different tempo or meter. Match them first.`); return; }
  mut(() => { s.bars += n.bars; s.rampTo = n.rampTo || 0; s.rampBars = n.rampBars || 0; S().sections.splice(i + 1, 1); S().arr = S().arr.filter(e => e.sec !== n.id); selectSec(s.id); });
  toast(`Merged ${n.label} into ${s.label}`);
}
// delete a section from the map: its bars, audio and click. Later sections keep their places.
export function deleteSection(s){
  const i = S().sections.indexOf(s), lbl = s.label, id = s.id;
  if (S().sections.length < 2) return toast("That's the only section, so it stays. Set Click to Off to lose just the click.");
  mut(() => {
    E.computeSrc(); const n = S().sections[i + 1];
    if (n){
      if (i === 0){ S().offset = Math.max(0, n.start); n.nudge = 0; }
      else n.nudge = (n.start - (s.start - (s.nudge || 0) / 1000)) * 1000;
    }
    const k = S().arr.findIndex(e => e.sec === id);
    S().sections.splice(i, 1); S().arr = S().arr.filter(e => e.sec !== id);
    const nx = S().arr[Math.max(0, k)] || S().arr[k - 1]; A.sel = nx ? nx.id : null;
  });
  toast(`Deleted ${lbl}. Undo brings it back.`);
}
export function addSection(){
  const last = S().sections[S().sections.length - 1];
  mut(() => {
    const n = E.normMeter({ id: E.uid(), label: E.nextLabel(), name: "", bars: 8, ...(last ? E.steady(last) : { bpm: 120, num: 4, den: 4, unit: "4" }), nudge: 0, mute: false });
    if (last){ n.groups = last.groups.slice(); if (E.hasRamp(last)) n.bpm = last.rampTo; }
    S().sections.push(n); const en = newEnt(n.id); S().arr.push(en); A.sel = en.id;
  });
}

/* ---------- the running order ---------- */
// move a section to a new position; holds stay with their positions in the timeline
export function moveSectionTo(from, to){
  to = E.clamp(to, 0, S().sections.length - 1); if (from === to) return;
  const moved = S().sections[from];
  mut(() => {
    E.computeSrc();
    const nudges = S().sections.map(x => x.nudge || 0), slots = S().sections.map(x => x.start);
    S().sections.splice(from, 1); S().sections.splice(to, 0, moved);
    S().sections.forEach((x, i) => { x.nudge = nudges[i]; delete x.pre; E.pin(x.id, slots[i]); }); S().sections[0].nudge = 0;
  });
}
// move parts as a block (the picked ones keep their order)
export function moveEnts(ids, slot){
  const arr = S().arr, picked = new Set(arr.filter(x => ids.includes(x.id)));
  const ins = arr.slice(0, slot).filter(x => !picked.has(x)).length, rest = arr.filter(x => !picked.has(x)), blk = arr.filter(x => picked.has(x));
  const out = [...rest.slice(0, ins), ...blk, ...rest.slice(ins)];
  if (out.every((x, k) => x === arr[k])) return false;
  mut(() => { S().arr = out; });
  return true;
}
export function resetOrder(){ mut(() => { S().arr = E.defaultArr(); A.sel = S().arr[0] && S().arr[0].id; }); toast("Back to the recording's order: every section once."); }

/* ---------- a part: how it plays ---------- */
export function setMode(en, m){
  mut(() => {
    en.skip = m === "skip"; if (m === "skip") return;
    if (m === "vamp" || m === "safety"){
      // a vamp starts out waiting for the MD's GO, a safety starts out set to play the same every night
      if (E.vtOf(en) !== m || !(en.open || en.safety)){ en.open = m === "vamp"; en.safety = m === "safety"; if (m === "safety" && en.repeat < 2) en.repeat = 3; }
      en.vt = m; if (!en.repeat || en.repeat < 1) en.repeat = 1;
      return;
    }
    en.open = false; en.safety = false; delete en.vt;
    if (m === "once") en.repeat = 1;
    if (m === "repeat" && en.repeat < 2) en.repeat = 2;
  });
}
export const modeOf = en => en.skip ? "skip" : (en.open || en.safety) ? (E.vtOf(en) || "vamp") : en.repeat > 1 ? "repeat" : "once";
export function setEnds(en, go){ mut(() => { en.vt = E.vtOf(en) || "vamp"; en.open = !!go; en.safety = !go; }); }
export function setPart(en, f, v){
  mut(() => {
    const nbOf = () => { const s = E.secById(en.sec); return s ? s.bars - (en.skipStart || 0) - (en.skipEnd || 0) : 1; };
    if (f === "cue") en.cue = !!v;
    else if (f === "label" || f === "name") en[f] = v;
    else if (f === "loopLen" || (f === "loopFrom" && en.loopTo == null && !en.loopFrom)){
      const nb = nbOf();
      const lf = f === "loopFrom" ? E.clamp(Math.round(+v || 1), 1, nb) : ((en.loopFrom | 0) || 1);
      const len = f === "loopLen" ? E.clamp(Math.round(+v || 1), 1, nb) : ((en.loopTo | 0) || nb) - ((en.loopFrom | 0) || 1) + 1;
      en.loopFrom = Math.min(lf, nb); en.loopTo = E.clamp(en.loopFrom + len - 1, en.loopFrom, nb);
      if (en.loopFrom === 1 && en.loopTo === nb){ delete en.loopFrom; delete en.loopTo; }
    }
    else if (f === "loopFrom"){
      // moving the start keeps the same length
      const nb = nbOf(), len = ((en.loopTo | 0) || nb) - ((en.loopFrom | 0) || 1) + 1;
      en.loopFrom = E.clamp(Math.round(+v || 1), 1, nb); en.loopTo = E.clamp(en.loopFrom + len - 1, en.loopFrom, nb);
      if (en.loopFrom === 1 && en.loopTo === nb){ delete en.loopFrom; delete en.loopTo; }
    }
    else if (f === "loopTo"){
      const nb = nbOf();
      en.loopTo = E.clamp(Math.round(+v || 1), 1, nb);
      const lf = (en.loopFrom | 0) || 1, lt = (en.loopTo | 0) || nb;
      if (lf > lt) en.loopFrom = lt;
      if (((en.loopFrom | 0) || 1) === 1 && ((en.loopTo | 0) || nb) === nb){ delete en.loopFrom; delete en.loopTo; }
    }
    else if (f === "repeat") en.repeat = E.clamp(Math.round(+v || 1), 1, 99);
    else if (f === "skipStart" || f === "skipEnd"){
      const s = E.secById(en.sec); en[f] = E.clamp(Math.round(+v || 0), 0, s ? s.bars - 1 : 0);
      if (s && en.skipStart + en.skipEnd >= s.bars){ en[f] = Math.max(0, s.bars - 1 - (f === "skipStart" ? en.skipEnd : en.skipStart)); toast("At least one bar has to play."); }
    }
    else if (f === "bars") en.bars = E.clamp(Math.round(+v || 1), 1, 999);
    else if (["sig", "groups", "unit", "clickOn", "bpm"].includes(f)){ if (!E.editMeter(en, f, v)) return; }
  });
}
export function duplicatePart(en){ mut(() => { const i = S().arr.indexOf(en), c = { ...en, id: E.uid() }; S().arr.splice(i + 1, 0, c); A.sel = c.id; }); }
export function removePart(en){
  const arr = S().arr, i = arr.indexOf(en);
  if (en.kind === "sec" && !arr.some((x, k) => k !== i && x.kind === "sec" && !x.skip)){ toast("That's the whole song, so it stays. To lose only the click, set Click to Off."); return; }
  mut(() => { arr.splice(i, 1); A.sel = (arr[i] || arr[i - 1] || {}).id; });
  if (en.kind === "sec") toast("Removed that part from the song (audio and click). Undo brings it back.");
}
export function addPartOf(secId){ const e = newEnt(secId); mut(() => { S().arr.push(e); A.sel = e.id; }); }
export function addIntro(){
  const first = S().arr.find(e => e.kind === "click" || E.secById(e.sec));
  const src = first ? (first.kind === "sec" ? E.secById(first.sec) : first) : null;
  const ne = E.normMeter({ id: E.uid(), kind: "click", label: "In", name: "Intro click", bars: 2, ...(src ? E.steady(src) : { bpm: 120, num: 4, den: 4, unit: "4" }), groups: src ? src.groups.slice() : undefined });
  mut(() => { S().arr.unshift(ne); A.sel = ne.id; });
  toast("Added 2 bars of intro click. Set its bars, tempo and time signature on the right.");
}
export function addClickBars(){
  const c = tl().find(x => A.playhead < x.t + x.dur);
  const ne = E.normMeter({ id: E.uid(), kind: "click", label: "+", name: "Extra bars", bars: 2, ...(c && c.bpm ? E.steady(c) : { bpm: 120, num: 4, den: 4, unit: "4" }) });
  mut(() => { S().arr.push(ne); A.sel = ne.id; });
  toast("Click bars added at the end. Drag them where they go.");
}

/* ---------- tap tempo ---------- */
export function tapTarget(){
  E.computeSrc(); const e = entById(A.sel), s = e && e.kind === "sec" ? E.secById(e.sec) : null;
  return s || S().sections.find(x => A.taps[0] >= x.start && A.taps[0] < x.end) || S().sections[0];
}
export function tapApply(fit){ const s = tapTarget(); if (!fit || !s) return; const b = Math.round(fit.bpm * 100) / 100; mut(() => s.bpm = b); toast(`${s.label} set to ${b} bpm`); }
export function tapStart(fit){ const s = tapTarget(); if (!s) return; startSecAt(s, fit ? fit.first : A.taps[0]); }

/* ---------- settings ---------- */
// count-in, click sound and mix settings: no anchoring needed, but undo and save still apply
export function setSetting(k, v){ mut(() => { A.S.set[k] = v; }, { free: true }); }
export function setSettingQuiet(k, v){ A.S.set[k] = v; invalidate(); }
