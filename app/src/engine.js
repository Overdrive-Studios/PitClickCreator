// Pit Click engine: everything that decides what the click does, with no screen code.
// The code here is carried over unchanged from Pit Click 1 (v48), where it was tested in use, so exports match.
// The interface calls use(project, track) whenever the song changes; every function below works on those.
"use strict";
let S = null, track = null;
export function use(project, trk){ S = project; track = trk; }
export const current = () => ({project: S, track});
let notify = () => {};
export function onNotice(fn){ notify = fn || (() => {}); }


/* ---------------- Meters, tempo and time ---------------- */
export const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
export const uid = () => Math.random().toString(36).slice(2, 9);
export const UNITS = {"16":0.25, "8":0.5, "8.":0.75, "4":1, "4.":1.5, "2":2, "2.":3};
export const USYM = {"16":"16th", "8":"♪", "8.":"♪.", "4":"♩", "4.":"♩.", "2":"half", "2.":"dotted half"};
export const UNAME = {"16":"16th", "8":"♪ 8th", "8.":"♪. dotted 8th", "4":"♩ quarter", "4.":"♩. dotted quarter", "2":"half", "2.":"dotted half"};
export const DSYM = {1:"whole", 2:"half", 4:"♩", 8:"♪", 16:"16th"};
export function feels(o){
  const out = [], n = o.num, has = k => out.some(f => f[1] === k);
  if (!simple(o)) out.push(["groups", o.groups.length]);
  out.push(["all", n]);
  for (let m = 2; m < n; m++) if (n % m === 0 && !has(n / m)) out.push(["e" + m, n / m]);
  if (simple(o) && n <= 6) out.push(["double", n * 2]);
  if (n > 1 && !has(1)) out.push(["bar", 1]);
  return out.sort((a, b) => a[1] - b[1]);
}
export const feelStep = o => o.clickOn === "bar" ? o.num : o.clickOn === "half" ? 2 : /^e\d+$/.test(o.clickOn || "") ? +o.clickOn.slice(1) : 0;
export const feelOk = (o, v) => feels(o).some(f => f[0] === v);
export const feelN = o => (feels(o).find(f => f[0] === o.clickOn) || [0, o.num])[1];
export const feelTxt = o => { const d = isCompound(o.num, o.den) ? "groups" : "all"; return o.clickOn && o.clickOn !== d ? "in " + feelN(o) : ""; };
export function editMeter(o, f, v){
  if (f === "sig"){ const sg = parseSig(v); if (!sg){ notify("Type a time signature like 4/4, 6/8 or 7/8."); return false; } if (sg.num !== o.num || sg.den !== o.den) setSig(o, sg); return true; }
  if (f === "groups"){ const g = parseGroups(v, o.num); if (!g){ notify(`Grouping must add up to ${o.num}, e.g. ${defGroups(o.num, o.den).join("+")}.`); return false; } o.groups = g; if (!feelOk(o, o.clickOn)) o.clickOn = simple(o) ? "all" : "groups"; return true; }
  if (f === "unit"){ if (UNITS[v]) o.unit = v; return true; }
  if (f === "clickOn"){ if (v === "half") v = "e2"; if (feelOk(o, v)) o.clickOn = v; return true; }
  if (f === "bpm"){ o.bpm = clamp(+v || o.bpm, 10, 600); return true; }
  return false;
}
export const isCompound = (n, d) => d >= 8 && n % 3 === 0 && n > 3;
export function defGroups(n, d){
  if (d < 8) return Array(n).fill(1);
  if (isCompound(n, d)) return Array(n / 3).fill(3);
  if (n <= 3) return [n];
  const g = Array(Math.floor(n / 2)).fill(2); if (n % 2) g[g.length - 1] = 3; return g;
}
export function defUnit(n, d){ if (isCompound(n, d)) return d === 16 ? "8." : "4."; return ({1:"4",2:"2",4:"4",8:"8",16:"16"})[d] || "4"; }
export function parseSig(str){ const m = String(str).match(/^\s*(\d{1,2})\s*\/\s*(1|2|4|8|16)\s*$/); if (!m) return null; const n = +m[1]; return n >= 1 && n <= 32 ? {num:n, den:+m[2]} : null; }
export function parseGroups(str, n){ const g = String(str).split(/[^0-9]+/).filter(Boolean).map(Number); return g.length && g.every(x => x > 0) && g.reduce((a, b) => a + b, 0) === n ? g : null; }
export function setSig(o, sig){ o.num = sig.num; o.den = sig.den; o.groups = defGroups(sig.num, sig.den); o.unit = defUnit(sig.num, sig.den); o.clickOn = isCompound(sig.num, sig.den) ? "groups" : "all"; }
export function normMeter(o){
  if (o.num == null){ o.num = o.beats || 4; o.den = 4; o.unit = "4"; }
  delete o.beats;
  if (!UNITS[o.unit]) o.unit = defUnit(o.num, o.den);
  if (!Array.isArray(o.groups) || o.groups.reduce((a, b) => a + b, 0) !== o.num) o.groups = defGroups(o.num, o.den);
  if (o.clickOn === "half") o.clickOn = "e2";
  if (!o.clickOn || (o.clickOn !== "all" && !feelOk(o, o.clickOn))) o.clickOn = isCompound(o.num, o.den) ? "groups" : "all";
  return o;
}
export const vtOf = e => e.vt || (e.open ? "vamp" : e.safety ? "safety" : "");
export const vtName = e => vtOf(e) === "safety" ? "safety" : "vamp";
export function normAll(){ S.sections.forEach(normMeter); S.arr.forEach(e => { if (e.kind === "click") normMeter(e); }); }
export const meterOf = o => ({bpm:o.bpm, num:o.num, den:o.den, unit:o.unit, groups:o.groups, clickOn:o.clickOn, rampTo:o.rampTo || 0, rampBars:o.rampBars || 0});
export const steady = o => ({...meterOf(o), rampTo:0, rampBars:0});
export const hasRamp = o => !!(o.rampTo && Math.abs(o.rampTo - o.bpm) > 1e-6);
export const TMC = new Map();
export function timeMap(o, bars){
  const key = [o.bpm, o.num, o.den, o.unit, o.groups.join("+"), o.clickOn, bars, o.rampTo || 0, o.rampBars || 0].join("|");
  let tm = TMC.get(key); if (tm) return tm;
  if (TMC.size > 300) TMC.clear();
  const n = o.num, P = n * bars, p0 = pulse(o), ramp = hasRamp(o);
  const rb = ramp ? clamp(Math.round(o.rampBars || bars), 1, bars) : 0, rs = (bars - rb) * n, rl = P - rs;
  const pt = new Float64Array(P + 1);
  for (let i = 0; i < P; i++){
    let len = p0;
    if (ramp && i >= rs){ const f = (i - rs + 1) / rl; len = p0 * o.bpm / (o.bpm + (o.rampTo - o.bpm) * f); }
    pt[i + 1] = pt[i] + len;
  }
  const barT = new Float64Array(bars + 1); for (let b = 0; b <= bars; b++) barT[b] = pt[b * n];
  const clicks = [];
  for (let b = 0; b < bars; b++){
    const arr = []; let pos = 0, beatNo = 0;
    if (feelStep(o)){
      const st = feelStep(o);
      for (let k = 0; k < n; k += st){ const q = b*n + k; arr.push([pt[q] - barT[b], k === 0 ? "acc" : "beat", ++beatNo, pt[q + st] - pt[q], q, st]); }
      clicks.push(arr); continue;
    }
    if (o.clickOn === "double"){
      for (let k = 0; k < n; k++){ const q = b*n + k, l = (pt[q + 1] - pt[q]) / 2; arr.push([pt[q] - barT[b], k === 0 ? "acc" : "beat", ++beatNo, l, q, 1]); arr.push([pt[q] - barT[b] + l, "beat", ++beatNo, l, q, 1]); }
      clicks.push(arr); continue;
    }
    o.groups.forEach((g, gi) => {
      if (o.clickOn === "groups"){ const q = b*n + pos; arr.push([pt[q] - barT[b], gi === 0 ? "acc" : "beat", ++beatNo, pt[q + g] - pt[q], q, g]); }
      else for (let k = 0; k < g; k++){ const q = b*n + pos + k; arr.push([pt[q] - barT[b], pos + k === 0 ? "acc" : (k === 0 || simple(o)) ? "beat" : "sub", ++beatNo, pt[q + 1] - pt[q], q, 1]); }
      pos += g;
    });
    clicks.push(arr);
  }
  tm = {bars, n, pt, barT, clicks, dur:pt[P], ramp};
  TMC.set(key, tm); return tm;
}
export function bpmAt(o, tm, q){ q = clamp(q, 0, tm.n * tm.bars - 1); const len = tm.pt[q + 1] - tm.pt[q]; return o.bpm * pulse(o) / len; }
export const pulse = o => (60 / o.bpm) * (4 / o.den) / UNITS[o.unit];   // seconds per denominator note
export const barDur = o => o.num * pulse(o);
export const simple = o => o.groups.every(g => g === 1);
export function barClicks(o){
  const p = pulse(o), out = []; let pos = 0, beatNo = 0;
  if (feelStep(o)){ const st = feelStep(o); for (let k = 0; k < o.num; k += st) out.push([k * p, k === 0 ? "acc" : "beat", ++beatNo, st * p]); return out; }
  if (o.clickOn === "double"){ for (let k = 0; k < o.num; k++){ out.push([k * p, k === 0 ? "acc" : "beat", ++beatNo, p / 2]); out.push([(k + .5) * p, "beat", ++beatNo, p / 2]); } return out; }
  o.groups.forEach((g, gi) => {
    if (o.clickOn === "groups"){ out.push([pos * p, gi === 0 ? "acc" : "beat", ++beatNo, g * p]); }
    else for (let k = 0; k < g; k++) out.push([(pos + k) * p, pos + k === 0 ? "acc" : (k === 0 || simple(o)) ? "beat" : "sub", ++beatNo, p]);
    pos += g;
  });
  return out;
}
export const sigTxt = o => `${o.num}/${o.den}${simple(o) || isCompound(o.num, o.den) && o.groups.every(g => g === 3) ? "" : " (" + o.groups.join("+") + ")"}${o.clickOn && feelTxt(o) ? " " + feelTxt(o) : ""}`;
export const tempoTxt = o => `${USYM[o.unit]} = ${fmtBpm(o.bpm)}` + (hasRamp(o) ? ` → ${fmtBpm(o.rampTo)} ${o.rampTo < o.bpm ? "rit." : "accel."}` : "");
export function fmtT(t){ t = Math.max(0, t); const m = Math.floor(t/60); const s = t - m*60; return m + ":" + (s < 10 ? "0" : "") + s.toFixed(1); }
export function parseTime(v){ const m = String(v).trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/); if (!m) return null; return (m[1] ? +m[1] * 60 : 0) + +m[2]; }
export function fmtT2(t){ const m = Math.floor(t/60); const s = t - m*60; return m + ":" + (s < 10 ? "0" : "") + s.toFixed(2); }
export const fmtBpm = b => (Math.round(b*100)/100).toString();

/* ---------------- The project: sections, running order, anchoring ---------------- */
export const DEFAULT_SET = {straight:false, countIn:2, ciClicks:0, sound:"beep", sub:1, accent:true, clickVol:0.8, trackVol:0.8, split:false, autoLabel:true, anchor:true, qlName:"", qlNum:"1", qlTrack:"none"};
export function letterFor(i){ let L = ""; i++; while (i > 0){ const r = (i - 1) % 26; L = String.fromCharCode(65 + r) + L; i = Math.floor((i - 1) / 26); } return L; }
export function relabel(){ if (S.set.autoLabel === false) return; S.sections.forEach((s, i) => s.label = letterFor(i)); }
export function snapshot(){ return JSON.stringify({offset:S.offset, sections:S.sections, arr:S.arr, set:S.set}); }
export const anchored = () => S.set.anchor !== false;
let PINS = null;
export function pin(id, t){ if (PINS) PINS[id] = t; }
export function startsById(){ computeSrc(); const m = {}; S.sections.forEach(x => m[x.id] = x.start); return m; }
export function reanchor(old, pins){
  let prevEnd = 0;
  S.sections.forEach((x, i) => {
    const want = pins && pins[x.id] != null ? pins[x.id] : old[x.id];
    const dur = timeMap(x, x.bars).dur;
    if (i === 0){ x.nudge = 0; if (want != null) S.offset = Math.max(0, +want.toFixed(4)); prevEnd = S.offset + dur; return; }
    if (want != null) x.nudge = +((want - prevEnd) * 1000).toFixed(3);
    prevEnd = prevEnd + (x.nudge || 0) / 1000 + dur;
  });
  computeSrc();
}
export const secById = id => S.sections.find(s => s.id === id);
export function nextLabel(){
  const used = new Set(S.sections.map(s => s.label));
  for (let i = 0; i < 26; i++){ const L = String.fromCharCode(65+i); if (!used.has(L)) return L; }
  let n = 1; while (used.has("A" + n)) n++; return "A" + n;
}
export function computeSrc(){
  let t = S.offset;
  for (const s of S.sections){ t += (s.nudge || 0) / 1000; s.start = t; s.end = t + timeMap(s, s.bars).dur; t = s.end; }
}
export function defaultArr(){ return S.sections.map(s => ({id:uid(), kind:"sec", sec:s.id, repeat:1, open:false, skipStart:0, skipEnd:0})); }

/* ---------------- Count-in ---------------- */
export const ciOn = () => (S.set.ciClicks | 0) > 0 || (S.set.countIn | 0) > 0;
export const ciTxt = () => (S.set.ciClicks | 0) > 0 ? `${S.set.ciClicks}-click` : `${S.set.countIn}-bar`;
export function ciOf(sec){
  if (!ciOn() || !sec) return null;
  const base = steady(sec), n = S.set.ciClicks | 0;
  if (n > 0){
    const bc = barClicks(base).filter(x => x[1] !== "sub"), p = pulse(base), k = bc.length ? bc[0][3] / p : 1;
    let m;
    if (k >= 1 - 1e-6 && Math.abs(k - Math.round(k)) < 1e-6){ const kk = Math.round(k); m = {...base, num:n * kk, groups:Array(n).fill(kk), clickOn: kk > 1 ? "groups" : "all"}; }
    else m = {...base, num:n, den:base.den * 2, groups:Array(n).fill(1), clickOn:"all"};   // feel twice a beat
    const tm = timeMap(m, 1);
    return {meter:m, tm, bars:1, dur:tm.dur};
  }
  const tm = timeMap(base, S.set.countIn);
  return {meter:base, tm, bars:S.set.countIn, dur:tm.dur};
}
export const ciChunk = (sec, extra) => { const c = ciOf(sec); return c ? {...c.meter, kind:"lead", tm:c.tm, barOff:0, dur:c.dur, src:null, click:true, clickFrom:0, bar:1 - c.bars, bars:c.bars, ciTxt:ciTxt(), name:"Count-in", label:"", ...extra} : null; };

/* ---------------- The timeline: what plays, in order ---------------- */
export function build(v, forExport, forceKeep){
  computeSrc();
  const ch = []; let t = 0;
  const push = c => { c.t = t; if (c.dur > 1e-6){ ch.push(c); t += c.dur; } };
  const secs = S.sections;
  let pre = 0, eA = null;   // pickup audio before bar 1, and the running-order entry that plays bar 1
  if (v === "map"){
    if (!secs.length){ if (track) push({kind:"tail", dur:track.dur, src:0, click:false}); }
    else {
      if (secs[0].start > 0) push({kind:"pre", dur:secs[0].start, src:0, click:false});
      let bar = 1;
      secs.forEach((s, i) => {
        const nx = secs[i+1];
        const end = nx ? Math.min(s.end, nx.start) : s.end;
        push({kind:"sec", sid:s.id, dur:end - Math.max(0, s.start), src:Math.max(0, s.start), ...meterOf(s), tm:timeMap(s, s.bars), barOff:0, bar, bars:s.bars, click:!s.mute, clickFrom:Math.max(0, -s.start), label:s.label, name:s.name});
        bar += s.bars;
        if (nx && nx.start > s.end) push({kind:"gap", dur:nx.start - s.end, src:s.end, click:false, name:"Hold · free time"});
      });
      const last = secs[secs.length-1];
      if (track && track.dur > last.end) push({kind:"tail", dur:track.dur - last.end, src:last.end, click:false});
    }
  } else {
    const ents = S.arr.filter(e => !e.skip && (e.kind === "click" || secById(e.sec)));
    // the count-in and any intro click bars are click only: the song starts exactly when the playhead reaches bar 1
    if (ents.length){
      const e0 = ents[0]; const i0 = e0.kind === "sec" ? secById(e0.sec) : e0;
      const ai = ents.findIndex(e => e.kind === "sec"); eA = ai >= 0 ? ents[ai] : null;
      pre = (eA && secs[0] && eA.sec === secs[0].id && !eA.skipStart) ? Math.max(0, secs[0].start) : 0;
      const P = pre;
      const before = ents.slice(0, Math.max(0, ai)).reduce((a, e) => a + timeMap(e, e.bars).dur, 0);
      const lc = ciChunk(i0); if (lc) push(lc);
    }
    const introBars = (() => { let n = 0; for (const e of ents){ if (e.kind === "sec") break; n += e.bars; } return n; })();
    let bar = 1 - introBars; let lastEnt = null;
    ents.forEach((e, k) => {
      const ei = S.arr.indexOf(e);
      if (e.kind === "sec"){
        const s = secById(e.sec); const tm = timeMap(s, s.bars);
        const a = e.skipStart || 0, z = s.bars - (e.skipEnd || 0), nb = z - a;
        if (nb <= 0) return;
        // the recording before bar 1 is part of the song: it plays after the count-in / intro click, with no click,
        // and the click comes in at bar 1. Drag bar 1 later and the click starts later; the song isn't shortened.
        if (e === eA && s === secs[0] && !a && s.start > 0.01){
          const pv = ch[ch.length - 1];
          // a beat or less before bar 1 is a pickup note: it plays over the end of the count-in / intro click, which still land on bar 1
          if (s.start <= barDur(s) / barClicks({...s, clickOn: isCompound(s.num, s.den) ? "groups" : "all"}).filter(x => x[1] !== "sub").length + 2e-3 && pv && (pv.kind === "lead" || pv.kind === "click") && pv.dur >= s.start - 1e-6) pv.src = s.start - pv.dur;
          else push({kind:"pre", dur:s.start, src:0, click:false, name:"Before the click"});
        }
        const reps = Math.max(1, e.repeat | 0);
        const piece = (b0, b1, extra) => { push({kind:"sec", sid:s.id, ent:ei, pass:0, passes:1, open:false, safety:false, goStart:false, dur:tm.barT[b1] - tm.barT[b0], src:s.start + tm.barT[b0], ...meterOf(s), tm, barOff:b0, bar, bars:b1 - b0, click:!s.mute, clickFrom:0, label:s.label, name:s.name, ...extra}); bar += b1 - b0; };
        // a vamp or safety can loop just some of the bars: the ones before play once on the way in, the ones after on the way out
        const loops = e.open || (e.safety && reps > 1);
        const la = loops ? a + clamp((e.loopFrom | 0) || 1, 1, nb) - 1 : a;
        const lb = loops ? Math.max(la + 1, a + clamp((e.loopTo | 0) || nb, 1, nb)) : z;
        if (la > a) piece(a, la, {goStart: !!e.cue && k > 0, part:"in"});
        for (let p = 0; p < reps; p++) piece(la, lb, {pass:p, passes:reps, vt:vtOf(e), open:!!e.open, safety: !e.open && !!e.safety && reps > 1, goStart: p === 0 && la === a && !!e.cue && k > 0, part: la > a || lb < z ? "loop" : undefined});
        if (lb < z) piece(lb, z, {part:"out"});
        // a hold / fermata between this section and the next one in the recording plays as free time
        const nx = ents[k + 1], si = secs.indexOf(s);
        // the next section starts before this one's last bar is over (you dragged it in close): this one is
        // cut off right there, so its last clicks sit as close to the next ones as they are in the recording
        if (nx && nx.kind === "sec" && !nx.cue && secs[si + 1] && nx.sec === secs[si + 1].id && !e.skipEnd && !nx.skipStart && !e.open && secs[si + 1].start < s.end - 1e-4){
          const lastC = ch[ch.length - 1];
          if (lastC && lastC.ent === ei){ const ov = Math.min(s.end - secs[si + 1].start, lastC.dur - 0.01); if (ov > 0){ lastC.dur -= ov; lastC.cutEnd = ov; t -= ov; } }
        }
        if (nx && nx.kind === "sec" && !nx.cue && secs[si + 1] && nx.sec === secs[si + 1].id && !e.skipEnd && !nx.skipStart && !e.open && secs[si + 1].start > s.end + 1e-4)
          push({kind:"gap", ent:ei, dur:secs[si + 1].start - s.end, src:s.end, click:false, name:"Hold · free time"});
      } else {
        const tm = timeMap(e, e.bars);
        push({kind:"click", ent:ei, pass:0, passes:1, goStart: !!e.cue && k > 0, dur:tm.dur, src:null, ...meterOf(e), tm, barOff:0, bar, bars:e.bars, click:true, clickFrom:0, label:e.label || "+", name:e.name || "Click bars"});
        bar += e.bars;
      }
      lastEnt = e;
    });
    const last = secs[secs.length-1];
    if (track && lastEnt && lastEnt.kind === "sec" && last && lastEnt.sec === last.id && !lastEnt.skipEnd && track.dur > last.end)
      push({kind:"tail", dur:track.dur - last.end, src:last.end, click:false, name:"Tail"});
  }

  // "Track straight through": the original recording runs on underneath while the click follows the
  // running order, so extra vamp / safety passes don't stretch the song. Exports always use the edit.
  // "Song length: stays as recorded": every section keeps its place in the recording, the track runs
  // straight through, and repeats (vamp / safety / ×N passes) fill the room before the next section
  // instead of pushing it later. Passes that don't fit are cut short and reported. Exports use the edit.
  ch.fit = {};
  // exports use exactly the same timeline as playback: what you hear is what you get
  if (v !== "map" && (S.set.straight || forceKeep) && track){
    const first = ch.find(c => (c.kind === "sec" || c.kind === "pre") && c.src != null);
    if (first){
      const shift = first.t - first.src, items = ch.filter(c => c.kind !== "tail" && c.kind !== "gap");
      const out = []; let cur = 0, slack = 0;
      const note = c => { if (c.ent == null) return null; return ch.fit[c.ent] || (ch.fit[c.ent] = {unit:0, unitBars:0, start:null, room:null, cut:0, next:null}); };
      for (const c of items) c.fullDur = c.dur;
      for (const c of items){
        if (c.t < first.t - 1e-9){ c.t = cur; cur += c.dur; out.push(c); continue; }   // count-in / intro click before bar 1
        const anchor = c.kind === "sec" && !(c.pass > 0) && c.part !== "out";
        let start = cur;
        if (anchor){
          const want = c.src + shift;
          if (want >= cur - slack - 1e-3) start = want;     // in recording order: snap to where it is in the track
        }
        if (start < cur - 1e-6){
          // the repeats before this ran past it: trim them back so this section stays put
          let over = cur - start;
          while (over > 1e-6 && out.length){
            const p = out[out.length - 1], take = Math.min(over, p.dur);
            const f = note(p); if (f) { f.cut += take; if (f.next == null) f.next = c.label || c.name; }
            p.dur -= take; over -= take; if (p.dur <= 1e-6) out.pop();
          }
          cur = start;
        } else if (start > cur + 1e-4){
          out.push({kind:"gap", dur:start - cur, click:false, name:"Track only (no click)"});
          cur = start;
        }
        if (anchor) slack = 0; else if (c.pass > 0) slack += c.dur;
        c.t = cur; out.push(c); cur += c.dur;
        if ((c.open || c.safety || c.passes > 1) && c.pass === 0){ const f = note(c); f.unit = c.dur; f.unitBars = c.bars; f.start = c.t; }
      }
      // how much room each repeating entry has before the next section in the recording
      for (const [k, f] of Object.entries(ch.fit)){
        if (f.start == null) continue;
        const own = items.filter(c => c.ent == k && c.part === "out").reduce((a, c) => a + (c.fullDur || c.dur), 0);
        const nxt = out.find(c => c.t > f.start + 1e-6 && c.kind === "sec" && !(c.pass > 0) && c.ent != k);
        f.room = Math.max(0, (nxt ? nxt.t : (track.dur + shift)) - f.start - own); f.next = nxt ? nxt.label : null;
      }
      // nothing before bar 1 plays the recording: the count-in and intro click stay click only
      let t2 = 0, reached = false; for (const c of out){ if (c === first) reached = true; c.t = t2; c.src = reached || c.src != null ? c.t - shift : null; t2 += c.dur; }
      ch.length = 0; out.forEach(c => ch.push(c)); t = t2;
      const endT = track.dur + shift; if (t < endT - 0.01) push({kind:"tail", dur:endT - t, src:t - shift, click:false, name:"Tail"});
    }
  }
  for (let i = 0; i < ch.length; i++){
    const a = ch[i-1], c = ch[i];
    c.contPrev = !!(a && a.src != null && c.src != null && Math.abs(a.src + a.dur - c.src) < 1e-4);
    if (a) a.contNext = c.contPrev;
  }
  ch.total = t;
  return ch;
}
export function beatsOf(c){
  const out = []; if (!c.click || !c.tm) return out;
  const tm = c.tm, b0 = c.barOff || 0, base = tm.barT[b0], from = c.clickFrom || 0;
  const sub = S.set.sub | 0 || 1;
  for (let b = b0; b < tm.bars; b++){
    const tb = from + tm.barT[b] - base; if (tb >= c.dur - 1e-6) break;
    for (const [t0, k0, , len, , g] of tm.clicks[b]){
      const k = k0 === "acc" && !S.set.accent ? "beat" : k0;
      // subdivide each click: simple meters by the setting; grouped clicks fill in their pulses
      const n = c.clickOn === "groups" ? (sub > 1 ? g : 1) : feelStep(c) ? (sub > 1 ? g : 1) : (simple(c) ? sub : 1);
      for (let j = 0; j < n; j++){
        const t = tb + t0 + j * len / n; if (t >= c.dur - 1e-6) return out;
        out.push([t, j > 0 ? "sub" : k]);
      }
    }
  }
  return out;
}

/* ---------------- Click sounds and rendering ---------------- */
export function clickSamples(sr, sound){
  // Each click rings until it has died away (-70 dB) and then fades to zero over the last 6 ms.
  // Cutting it off while still audible makes a second tick ~45 ms later, which sounds like an echo.
  const mk = (parts, dur, amp) => {
    const slowest = Math.min(...parts.map(p => p[2]));
    const n = Math.round(Math.max(dur, 8.06 / slowest) * sr), a = new Float32Array(n), fade = Math.round(0.006 * sr);
    for (let i = 0; i < n; i++){
      const t = i/sr; let v = 0;
      for (const [f, w, dec] of parts) v += w * Math.sin(2*Math.PI*f*t) * Math.exp(-t*dec);
      const atk = Math.min(1, i / (0.0008*sr));
      const rel = i >= n - fade ? 0.5 + 0.5 * Math.cos(Math.PI * (i - (n - fade)) / fade) : 1;
      a[i] = v * amp * atk * rel;
    }
    return a;
  };
  if (sound === "wood") return {
    acc: mk([[2500,.7,140],[3900,.4,190],[1250,.25,120]], .05, .9),
    beat: mk([[1900,.7,150],[3000,.4,200],[950,.25,130]], .05, .7),
    sub: mk([[1900,.7,220],[3000,.3,260]], .035, .35)};
  if (sound === "low") return {
    acc: mk([[1050,1,70],[2100,.2,110]], .06, .9),
    beat: mk([[780,1,75],[1560,.2,110]], .06, .72),
    sub: mk([[780,1,110]], .04, .34)};
  return {
    acc: mk([[1760,1,85]], .045, .85),
    beat: mk([[1320,1,90]], .045, .66),
    sub: mk([[990,1,130]], .03, .32)};
}
export const clickCache = {};
export function renderChunks(r){
  const sr = track.sr; const n = Math.ceil(r.total * sr) + 1;
  const L = new Float32Array(n), Rr = new Float32Array(n), K = new Float32Array(n);
  const c0 = track.ch[0], c1 = track.ch[1] || track.ch[0];
  const F = Math.round(0.004 * sr);
  for (const c of r){
    if (c.src != null){
      const s0 = Math.round(c.src * sr), o0 = Math.round(c.t * sr), len = Math.round(c.dur * sr);
      const fi = !c.contPrev, fo = !c.contNext;
      for (let j = 0; j < len; j++){
        const si = s0 + j, oi = o0 + j; if (si < 0 || si >= track.len || oi >= n) continue;
        let g = 1; if (fi && j < F) g = j / F; if (fo && j > len - F) g = Math.min(g, (len - j) / F);
        L[oi] += c0[si] * g; Rr[oi] += c1[si] * g;
      }
    }
    if (c.click){
      const smp = renderChunks.cs || (renderChunks.cs = {}); const key = sr + S.set.sound;
      const cb = smp[key] || (smp[key] = clickSamples(sr, S.set.sound));
      for (const [t, k] of beatsOf(c)){ const o = Math.round((c.t + t) * sr), b = cb[k]; for (let j = 0; j < b.length && o + j < n; j++) K[o + j] += b[j]; }
    }
  }
  return {sr, L, R:Rr, K};
}

/* ---------------- Tempo detection and waveform peaks ---------------- */
export function makeFFT(n){
  const rev = new Uint32Array(n), bits = Math.log2(n);
  for (let i = 0; i < n; i++){ let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  const cs = new Float32Array(n/2), sn = new Float32Array(n/2);
  for (let k = 0; k < n/2; k++){ cs[k] = Math.cos(2*Math.PI*k/n); sn[k] = Math.sin(2*Math.PI*k/n); }
  return (re, im) => {
    for (let i = 0; i < n; i++){ const j = rev[i]; if (j > i){ let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1){
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0; j < half; j++){
        const k = j * step, a = i + j, b = a + half;
        const tr = re[b]*cs[k] + im[b]*sn[k], ti = im[b]*cs[k] - re[b]*sn[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  };
}
export function detectTempo(t0, t1){
  const tr = track; if (!tr) return null;
  const ds = Math.max(1, Math.round(tr.sr / 22050)), srd = tr.sr / ds;
  const N = 512, H = 256, hopS = H / srd;
  const i0 = Math.max(0, Math.floor(t0 * tr.sr)), i1 = Math.min(tr.len, Math.floor(t1 * tr.sr));
  const M = Math.floor((i1 - i0) / ds); if (M < N * 4) return null;
  const m = new Float32Array(M);
  for (let i = 0; i < M; i++){ const j = i0 + i*ds; let s = 0; for (const c of tr.ch) s += c[j]; m[i] = s; }
  const F = Math.floor((M - N) / H); if (F < 300) return null;
  const fft = makeFFT(N), re = new Float32Array(N), im = new Float32Array(N), win = new Float32Array(N), prev = new Float32Array(N/2), env = new Float32Array(F);
  for (let k = 0; k < N; k++) win[k] = 0.5 - 0.5*Math.cos(2*Math.PI*k/N);
  for (let f = 0; f < F; f++){
    const o = f * H; for (let k = 0; k < N; k++){ re[k] = m[o+k] * win[k]; im[k] = 0; }
    fft(re, im); let flux = 0;
    for (let k = 1; k < N/2; k++){ const mag = Math.log1p(100 * Math.sqrt(re[k]*re[k] + im[k]*im[k])); const d = mag - prev[k]; if (d > 0) flux += d; prev[k] = mag; }
    env[f] = f ? flux : 0;
  }
  const W = 16, ps = new Float64Array(F + 1); for (let i = 0; i < F; i++) ps[i+1] = ps[i] + env[i];
  const e = new Float32Array(F); let emax = 0;
  for (let i = 0; i < F; i++){ const a = Math.max(0, i - W), b = Math.min(F, i + W + 1); const v = env[i] - (ps[b] - ps[a]) / (b - a); e[i] = v > 0 ? v : 0; if (e[i] > emax) emax = e[i]; }
  if (emax <= 0) return null;
  const minL = Math.floor(60/200/hopS), maxL = Math.ceil(60/55/hopS);
  const acf = new Float32Array(maxL + 2);
  for (let L = minL - 1; L <= maxL + 1; L++){ let s = 0; for (let i = 0; i + L < F; i++) s += e[i] * e[i+L]; acf[L] = s / (F - L); }
  let best = -1, bL = minL;
  for (let L = minL; L <= maxL; L++){
    const bpm = 60 / (L * hopS); const w = Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.9) ** 2);
    const v = acf[L] * w; if (v > best && acf[L] >= acf[L-1] && acf[L] >= acf[L+1]){ best = v; bL = L; }
  }
  const y0 = acf[bL-1], y1 = acf[bL], y2 = acf[bL+1]; const dn = y0 - 2*y1 + y2;
  const Lf = bL + (dn ? 0.5 * (y0 - y2) / dn : 0);
  const bpm0 = 60 / (Lf * hopS);
  const score = (bpm) => {
    const Pd = 60 / bpm / hopS; let bs = -1, bph = 0;
    for (let ph = 0; ph < Pd; ph += 0.5){ let s = 0, n = 0; for (let x = ph; x < F - 1; x += Pd){ const i = x | 0, fr = x - i; s += e[i]*(1-fr) + e[i+1]*fr; n++; } s /= n; if (s > bs){ bs = s; bph = ph; } }
    return [bs, bph];
  };
  let bb = bpm0, bs = -1, bph = 0;
  for (let b = bpm0 * 0.97; b <= bpm0 * 1.03; b += 0.02){ const [s, ph] = score(b); if (s > bs){ bs = s; bb = b; bph = ph; } }
  const bi = Math.round(bb); const [si, phi] = score(bi);
  if (si >= bs * 0.97){ bb = bi; bph = phi; }
  else { const bh = Math.round(bb * 2) / 2; const [sh, phh] = score(bh); if (sh >= bs * 0.98){ bb = bh; bph = phh; } }
  const centre = (N / 2) / srd;
  let fo = 0; while (fo < F && e[fo] < emax * 0.25) fo++;
  return {bpm: bb, beat: t0 + bph * hopS + centre, firstOnset: t0 + fo * hopS + centre};
}
export function onsetEnvelope(t0, t1){
  const tr = track; if (!tr) return null;
  const ds = Math.max(1, Math.round(tr.sr / 22050)), srd = tr.sr / ds;
  const N = 256, H = 64;   // ~12 ms window, ~3 ms steps
  const i0 = Math.max(0, Math.floor(t0 * tr.sr)), i1 = Math.min(tr.len, Math.floor(t1 * tr.sr));
  const M = Math.floor((i1 - i0) / ds); if (M < N * 2) return null;
  const m = new Float32Array(M);
  for (let i = 0; i < M; i++){ const j = i0 + i*ds; let v = 0; for (const c of tr.ch) v += c[j]; m[i] = v; }
  const F = Math.floor((M - N) / H); if (F < 20) return null;
  const fft = makeFFT(N), re = new Float32Array(N), im = new Float32Array(N), win = new Float32Array(N), prev = new Float32Array(N/2), env = new Float32Array(F);
  for (let k = 0; k < N; k++) win[k] = 0.5 - 0.5*Math.cos(2*Math.PI*k/N);
  for (let f = 0; f < F; f++){
    const o = f * H; for (let k = 0; k < N; k++){ re[k] = m[o+k] * win[k]; im[k] = 0; }
    fft(re, im); let flux = 0;
    // skip the lowest bins: bass notes smear in time, the attack lives higher up
    for (let k = 3; k < N/2; k++){ const mag = Math.log1p(100 * Math.sqrt(re[k]*re[k] + im[k]*im[k])); const d = mag - prev[k]; if (d > 0) flux += d; prev[k] = mag; }
    env[f] = f ? flux : 0;
  }
  const W = 24, ps = new Float64Array(F + 1); for (let i = 0; i < F; i++) ps[i+1] = ps[i] + env[i];
  const e = new Float32Array(F);
  for (let i = 0; i < F; i++){ const a = Math.max(0, i - W), b = Math.min(F, i + W + 1); const v = env[i] - (ps[b] - ps[a]) / (b - a); e[i] = v > 0 ? v : 0; }
  const sm = new Float32Array(F); for (let i = 1; i < F - 1; i++) sm[i] = 0.25*e[i-1] + 0.5*e[i] + 0.25*e[i+1];
  // spectral flux peaks a few ms before the attack; +5 ms puts the envelope on the hit itself
  return {e:sm, F, hopS:H / srd, base: i0 / tr.sr + (N / 2) / srd + ONSET_BIAS};
}
let ONSET_BIAS = 0.0025;
export function envAt(E, t){ const x = (t - E.base) / E.hopS; if (x < 0 || x >= E.F - 1) return 0; const i = x | 0, f = x - i; return E.e[i] * (1 - f) + E.e[i + 1] * f; }
export function fitSection(s, fitTempo){
  computeSrc(); const i = S.sections.indexOf(s), nx = S.sections[i + 1];
  const end = Math.min(nx ? Math.min(s.end, nx.start) : s.end, track.dur);
  if (end - s.start < 0.5) return null;
  const E = onsetEnvelope(Math.max(0, s.start - 0.3), Math.min(track.dur, end + 0.3)); if (!E) return null;
  const tm = timeMap(s, s.bars), beats = [];
  for (let b = 0; b < tm.bars; b++) for (const c of tm.clicks[b]){ if (c[1] === "sub") continue; const t = tm.barT[b] + c[0]; if (t < end - s.start - 0.02) beats.push([t, c[1] === "acc" ? 1.3 : 1]); }
  if (beats.length < 3) return null;
  const score = (d, k) => { let v = 0; for (const [t, w] of beats) v += w * envAt(E, s.start + d + t * k); return v; };
  let best = -1, bd = 0, bk = 1, sum = 0, n = 0;
  const ks = fitTempo && beats.length >= 8 ? (() => { const a = []; for (let j = -20; j <= 20; j++) a.push(1 + j * 0.0005); return a; })() : [1];
  // baseline: how the grid scores at arbitrary offsets, to judge whether there are real hits
  for (let d = -0.15; d <= 0.15 + 1e-9; d += 0.003){ sum += score(d, 1); n++; }
  for (const k of ks) for (let d = -0.15; d <= 0.15 + 1e-9; d += 0.003){ const v = score(d, k); if (v > best){ best = v; bd = d; bk = k; } }
  for (let k = bk - 0.0006; k <= bk + 0.0006 + 1e-9; k += (ks.length > 1 ? 0.0001 : 1)) for (let d = bd - 0.004; d <= bd + 0.004 + 1e-9; d += 0.0005){ const v = score(d, k); if (v > best){ best = v; bd = d; bk = k; } }
  const conf = n ? best / (sum / n + 1e-9) : 0;
  // once the tempo gets rounded to a clean number, the start has to be re-fitted for that tempo
  const refit = k => { let b2 = -1, d2 = bd; for (let d = bd - 0.08; d <= bd + 0.08 + 1e-9; d += 0.0005){ const v = score(d, k); if (v > b2){ b2 = v; d2 = d; } } return d2; };
  return {d:bd, k:bk, conf, refit};
}
export function applyFit(s, f){
  let bpm = s.bpm / f.k; if (Math.abs(bpm - Math.round(bpm)) < 0.08) bpm = Math.round(bpm); else bpm = Math.round(bpm * 100) / 100;
  const k = s.bpm / bpm; // the scale actually applied after rounding
  const d = Math.abs(k - f.k) > 1e-7 ? f.refit(k) : f.d;
  if (hasRamp(s)){ let r = s.rampTo / k; s.rampTo = Math.abs(r - Math.round(r)) < 0.06 ? Math.round(r) : Math.round(r * 100) / 100; }
  s.bpm = bpm;
  const t = Math.max(0, s.start + d); f.d = d;
  if (S.sections[0] === s) S.offset = t;
  pin(s.id, t);
}
export function computePeaks(tr){
  const R = 200, n = Math.ceil(tr.dur * R), mx = new Float32Array(n), mn = new Float32Array(n), step = tr.sr / R;
  const nc = tr.ch.length;
  for (let b = 0; b < n; b++){
    const a = Math.floor(b * step), z = Math.min(tr.len, Math.floor((b + 1) * step)); let hi = 0, lo = 0;
    for (let i = a; i < z; i += 2){ let v = 0; for (let c = 0; c < nc; c++) v += tr.ch[c][i]; v /= nc; if (v > hi) hi = v; if (v < lo) lo = v; }
    mx[b] = hi; mn[b] = lo;
  }
  let pk = 0; for (let b = 0; b < n; b++) pk = Math.max(pk, mx[b], -mn[b]);
  const g = pk > 0 ? 0.95 / pk : 1; for (let b = 0; b < n; b++){ mx[b] *= g; mn[b] *= g; }
  tr.peaks = {max:mx, min:mn, rate:R, gain:g};
}

/* ---------------- Files: WAV, MIDI, zip ---------------- */
export function wav24(chs, sr){
  // RIFF chunks must be an even number of bytes: an odd-length data chunk gets a pad byte, or Core Audio (QLab) can refuse the file
  const n = chs[0].length, nc = chs.length, ba = nc * 3, pad = (n * ba) & 1, buf = new ArrayBuffer(44 + n * ba + pad), dv = new DataView(buf), u8 = new Uint8Array(buf);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) u8[o + i] = s.charCodeAt(i); };
  ws(0, "RIFF"); dv.setUint32(4, 36 + n * ba + pad, true); ws(8, "WAVE"); ws(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, nc, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * ba, true); dv.setUint16(32, ba, true); dv.setUint16(34, 24, true); ws(36, "data"); dv.setUint32(40, n * ba, true);
  let p = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++){ let v = chs[c][i]; v = v > 1 ? 1 : v < -1 ? -1 : v; const iv = Math.round(v * 8388607); u8[p] = iv & 255; u8[p+1] = (iv >> 8) & 255; u8[p+2] = (iv >> 16) & 255; p += 3; }
  return u8;
}
export function midiFile(r){
  const PPQ = 480, ev = []; let tick = 0, lastBpm = null, lastBeats = null;
  const fc = r.find(c => c.bpm); const firstQ = fc ? 60 / (pulse(fc) * fc.den / 4) : 120;
  const txt = s => [...new TextEncoder().encode(s)];
  ev.push([0, [0xFF, 0x03, ...vl(txt("Click").length), ...txt("Click")]]);
  const tempoEv = (at, qbpm) => { if (Math.abs(qbpm - (lastBpm || 0)) < 1e-6) return; const us = Math.round(60e6 / qbpm); ev.push([at, [0xFF, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255]]); lastBpm = qbpm; };
  for (const c of r){
    // MIDI tempo is always quarter notes per minute; ramps get a tempo change on every pulse
    const tm = c.tm, q0 = tm ? (c.barOff || 0) * tm.n : 0, base = tm ? tm.pt[q0] : 0, from = c.clickFrom || 0, qpp = c.den ? 4 / c.den : 1;
    const qAt = q => 60 / ((tm.pt[q + 1] - tm.pt[q]) / qpp);
    const bpm = tm ? qAt(Math.min(q0, tm.pt.length - 2)) : (lastBpm || firstQ);
    const tickAt = t => {
      if (!tm || t < from) return tick + Math.round(t * bpm / 60 * PPQ);
      const pre = Math.round(from * bpm / 60 * PPQ), u = base + t - from;
      let lo = q0, hi = tm.pt.length - 1; while (hi - lo > 1){ const m = (lo + hi) >> 1; if (tm.pt[m] <= u) lo = m; else hi = m; }
      const fr = (u - tm.pt[lo]) / (tm.pt[lo + 1] - tm.pt[lo] || 1);
      return tick + pre + Math.round((lo - q0 + fr) * PPQ * qpp);
    };
    tempoEv(tick, bpm);
    if (tm && tm.ramp){ const pre = Math.round(from * bpm / 60 * PPQ); for (let q = q0; q < tm.pt.length - 1 && tm.pt[q] - base + from < c.dur - 1e-6; q++) tempoEv(tick + pre + Math.round((q - q0) * PPQ * qpp), qAt(q)); }
    if (c.num && c.num + "/" + c.den !== lastBeats){ ev.push([tick, [0xFF, 0x58, 4, c.num, Math.log2(c.den), 24, 8]]); lastBeats = c.num + "/" + c.den; }
    if ((c.kind === "sec" || c.kind === "click") && (c.pass === 0 || c.passes > 1)){
      const m = txt(`${c.label} ${c.name || ""}${c.passes > 1 ? ` (${c.pass + 1}/${c.passes})` : ""}`.trim());
      ev.push([tick, [0xFF, 0x06, ...vl(m.length), ...m]]);
    }
    if (c.kind === "lead" && c.click) ev.push([tickAt(from), [0xFF, 0x06, 8, ...txt("Count-in")]]);
    if (c.kind === "gap"){ const m = txt("Hold"); ev.push([tick, [0xFF, 0x06, ...vl(m.length), ...m]]); }
    for (const [t, k] of beatsOf(c)){
      const at = tickAt(t), note = k === "acc" ? 76 : k === "beat" ? 77 : 42, vel = k === "acc" ? 120 : k === "beat" ? 95 : 60;
      ev.push([at, [0x99, note, vel]]); ev.push([at + 60, [0x89, note, 0]]);
    }
    const endT = tickAt(c.dur);
    tick = endT;
  }
  ev.push([tick, [0xFF, 0x2F, 0]]);
  ev.sort((a, b) => a[0] - b[0] || (b[1][0] === 0xFF) - (a[1][0] === 0xFF) || (a[1][0] === 0x89 ? -1 : 0));
  for (let i = ev.length - 1; i > 0; i--) if (ev[i][1][1] === 0x2F && i !== ev.length - 1) ev.splice(i, 1);
  const body = []; let last = 0;
  for (const [t, d] of ev){ body.push(...vl(t - last), ...d); last = t; }
  const out = [0x4D,0x54,0x68,0x64, 0,0,0,6, 0,0, 0,1, PPQ >> 8, PPQ & 255, 0x4D,0x54,0x72,0x6B, (body.length >>> 24) & 255, (body.length >> 16) & 255, (body.length >> 8) & 255, body.length & 255, ...body];
  return new Uint8Array(out);
}
export function vl(n){ const b = [n & 0x7F]; while ((n >>= 7)) b.unshift((n & 0x7F) | 0x80); return b; }
let CRC; function crc32(u){ if (!CRC){ CRC = new Uint32Array(256); for (let i = 0; i < 256; i++){ let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[i] = c >>> 0; } } let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
export function zip(files){
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  for (const f of files){
    const nm = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, 0x5A21, true);
    h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    parts.push(h.buffer, nm, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, 0, true); c.setUint16(14, 0x5A21, true);
    c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    cen.push(c.buffer, nm); off += 30 + nm.length + sz;
  }
  const cs = cen.reduce((a, b) => a + b.byteLength, 0);
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, e.buffer], {type:"application/zip"});
}
export function mixCentre(L, R, K){
  const g = Math.SQRT1_2, ML = new Float32Array(L.length), MR = new Float32Array(L.length); let pk = 0;
  for (let i = 0; i < ML.length; i++){ ML[i] = L[i] + K[i] * g; MR[i] = R[i] + K[i] * g; const a = Math.max(Math.abs(ML[i]), Math.abs(MR[i])); if (a > pk) pk = a; }
  if (pk > 0.98){ const k = 0.98 / pk; for (let i = 0; i < ML.length; i++){ ML[i] *= k; MR[i] *= k; } }
  return [ML, MR];
}
export function runSheet(r){
  const lines = [`${track.name} — running order`, `Count-in: ${ciOn() ? ciTxt().replace("-", " ") + "s" : "none"}`, ""];
  for (const c of r){
    if (c.kind !== "sec" && c.kind !== "click") continue;
    lines.push(`${fmtT2(c.t).padStart(8)}  m.${String(c.bar).padStart(4)}–${c.bar + c.bars - 1}  [${c.label}] ${c.name || ""}  ${sigTxt(c)}  ${tempoTxt(c)}${c.passes > 1 ? `  pass ${c.pass + 1}/${c.passes}` : ""}${c.open && c.pass === 0 ? "  (loops till GO live)" : ""}${c.safety && c.pass === 0 ? "  (set: plays " + c.passes + " times)" : ""}${c.kind === "click" ? "  (click only)" : ""}`);
  }
  lines.push("", `Total ${fmtT2(r.total)}`);
  return lines.join("\n");
}

/* ---------------- QLab ---------------- */
export const ascii = v => String(v ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();
export const fileSafe = v => ascii(v).replace(/[\\/:*?"<>|]+/g, "-").trim() || "Song";
export const asq = v => ascii(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
export const qlFOH = () => S.set.qlTrack === "foh";
export const qlMix = () => S.set.qlTrack === "mix";
export const qlHasTrack = () => qlFOH() || qlMix();   // the track is in the files, so they play from the top of the song
export const qlRouting = () => qlMix() ? "Track in stereo with the click down the centre, on outputs 1 and 2. Never send it to FOH." : qlFOH() ? "Click is on output 1 (in-ears), track on output 2 (FOH)." : "Click only, on outputs 1 and 2 (both ears of the in-ears). The track is not in the file.";
export const qlSong = () => (S.set.qlName || "").trim() || (track && !track.demo ? track.name : "Demo song");
export function qlabPlan(o = {}){
  // o.joinIn: the song before flows into this one (start right on bar 1, no count-in, nothing trimmed)
  // o.joinOut: this song flows into the next (end exactly on its last bar line, no ring-out)
  const r = build("show", true).filter(c => !(c.open && c.pass > 0));   // set-count repeats stay in the audio as written
  const segs = []; let cur = [];
  // Click only: when the click stops for a while (dialogue, free time, sections with no click) and then comes
  // back, the comeback is its own GO with a count-in. Waiting inside one cue would drift out of time with the stage.
  // a new cue starts only at your own Wait-for-GO points: nothing is split or added that you didn't set
  for (const c of r){ if (c.goStart && cur.length){ segs.push(cur); cur = []; } cur.push(c); }
  if (cur.length) segs.push(cur);
  const song = o.song || qlSong(), base = o.base || ascii(S.set.qlNum || "1") || "1";
  let n = 0; const num = () => (n++ === 0 ? base : base + "." + (n - 1));
  const cues = [];
  segs.forEach((seg, si) => {
    let list = seg.map(c => ({...c})), trimmed = false;
    const music = c => c.kind === "sec" || c.kind === "click";
    const jIn = !!o.joinIn && si === 0, jOut = !!o.joinOut && si === segs.length - 1;
    if (jIn){ const f0 = list.findIndex(music); if (f0 > 0) list = list.slice(f0); }        // straight onto bar 1
    if (jOut){ while (list.length > 1 && !music(list[list.length - 1])) list.pop(); }      // end on the last bar line
    if (!qlHasTrack() && !jIn && !jOut){
      // click only: the cue starts where the click comes in (with the count-in), not at the top of the song,
      // and stops after the last click. Nothing in front of the click to drift out of time.
      let fi = list.findIndex(c => music(c) && c.click);
      if (fi < 0) return;                                   // no click in this part at all: no cue
      // drop only dead air before the first click (recording before bar 1, sections with no click, holds).
      // Your count-in stays if it runs straight into the first click; no bars are ever added.
      while (fi > 0 && list[fi - 1].kind === "lead" && list[fi - 1].click) fi--;
      if (fi > 0){ list = list.slice(fi); trimmed = true; }
      let li = list.length - 1; while (li > 0 && !(music(list[li]) && list[li].click)) li--;
      if (li < list.length - 1){ list = list.slice(0, li + 1); list.push({kind:"tail", dur:1.5, src:null, click:false, name:"Ring-out"}); }
    }
    const first = list.find(music);
    if (si > 0 && !jIn && first){ const lc = ciChunk(first); if (lc) list.unshift(lc); }   // a Wait-for-GO point: the same count-in you hear on GO here
    let t = 0; list.forEach(c => { c.t = t; t += c.dur; }); list.total = t;
    list.forEach((c, i) => { const a = list[i - 1]; c.contPrev = !!(a && a.src != null && c.src != null && Math.abs(a.src + a.dur - c.src) < 1e-4); if (a) a.contNext = c.contPrev; });
    list[list.length - 1].contNext = false;
    const marks = [], vamps = []; let last = 1;
    for (const c of list){
      if (!c.open) continue;
      const a = c.t, b = c.t + c.dur, cnt = -1;   // loops until its GO
      if (a >= 0.05 && !marks.some(m => Math.abs(m.time - a) < 0.001)) marks.push({time:a, count:1});
      if (b <= t - 0.05) marks.push({time:b, count:cnt}); else last = cnt;
      vamps.push(c);
    }
    marks.sort((x, y) => x.time - y.time);
    const part = segs.length > 1 ? ` (part ${si + 1})` : "";
    const aNum = num(), lead = list[0].kind === "lead" && list[0].click ? (list[0].ciTxt || list[0].bars + "-bar") : "";
    const from = first ? `m.${first.bar}${first.label ? " [" + first.label + "]" : ""}` : "";
    cues.push({type:"audio", joinPrev:jIn, joinNext:jOut, song, num:aNum, name:song + part, file:`${aNum} - ${fileSafe(song + part)}.wav`, list, marks, last, dur:t,
      what: trimmed && (si > 0 || (first && first.bar > 1)) ? `Click in at ${from}. GO on the MD's cue${lead ? `: ${lead} count-in, then ${from}` : `, click starts at ${from}`}.` : si === 0 ? `Starts the song${lead ? `: ${lead} count-in in the click, then ${from}` : ""}.` : `Stopped point. GO on the MD's cue${lead ? `: ${lead} count-in, then ${from}` : `, plays from ${from}`}.`,
      notes: (trimmed && (si > 0 || (first && first.bar > 1)) ? `Click in at ${from}: GO on the MD's cue` : si === 0 ? "GO starts the song" : "Stopped point: GO on the MD's cue") + (lead ? `. ${lead} count-in in the click first` : "") + ". " + qlRouting()});
    let sk = 0;
    for (const v of vamps){
      if (v.vt === "safety"){
        const nm = `End safety ${v.label} ${v.name || ""}`.trim(), bars = v.bars > 1 ? `m.${v.bar}-${v.bar + v.bars - 1}` : `m.${v.bar}`;
        cues.push({type:"devamp", safety:true, song, num:num(), target:aNum, name:nm, passes:v.passes,
          what:`${nm} (${bars}, rehearsed ${v.passes} time${v.passes > 1 ? "s" : ""}). Loops until this GO, on the MD's cue. It finishes the pass, then carries on.`,
          notes:`Safety ${bars} loops until this GO (rehearsal track plays it ${v.passes} time${v.passes > 1 ? "s" : ""}). Press on the MD's cue: during the first pass to skip it. It finishes the pass it's on, then the song carries on in time.`});
        continue;
      }
      const nm = `Leave vamp ${v.label} ${v.name || ""}`.trim(), bars = v.bars > 1 ? `m.${v.bar}-${v.bar + v.bars - 1}` : `m.${v.bar}`;
      cues.push({type:"devamp", song, num:num(), target:aNum, name:nm, passes:v.passes, what:`${nm} (${bars}${v.passes > 1 ? `, rehearsed ${v.passes} times` : ""}). Press while it's looping, on the MD's cue. It finishes the pass, then carries on.`,
        notes:`Vamp ${bars} loops until this GO. Press it while the vamp is looping, on the MD's cue. It finishes the current pass, then the song carries on.`});
    }
  });
  return cues;
}
export function qlabScript(cues, song){
  const audio = cues.filter(c => c.type === "audio");
  const t = x => (Math.round(x * 1000) / 1000).toFixed(3);
  const L = [
`-- Pit Click -> QLab 5 cue builder for "${asq(song)}"`,
`--`,
`-- 1. Keep this script in the same folder as the .wav files (QLab plays them from there).`,
`-- 2. Open QLab 5 and your show workspace. Click the cue these should go after.`,
`-- 3. Press Run (the play button) in Script Editor. The first time, macOS asks to let`,
`--    Script Editor control QLab: click Allow (or OK).`,
`--`,
`-- ${qlMix() ? "Outputs 1 and 2 = track in stereo with the click down the centre." : qlFOH() ? "Output 1 = click (band and MD in-ears). Output 2 = track (FOH)." : "Outputs 1 and 2 = click in both ears (band and MD in-ears). Click only: the track is not in these files."}`,
``,
`property audioFiles : {${audio.map(c => `"${asq(c.file)}"`).join(", ")}}`,
``,
`on run`,
`	set baseFolder to my findFolder()`,
`	if baseFolder is missing value then return`,
`	tell application id "com.figure53.QLab.5"`,
`		activate`,
`		if (count of workspaces) is 0 then`,
`			display dialog "Open your QLab workspace first, then run this again." buttons {"OK"} default button 1`,
`			return`,
`		end if`,
`	end tell`,
`	set problems to {}`,
`	tell application id "com.figure53.QLab.5" to set mainList to current cue list of front workspace`];
  cues.forEach((c, i) => {
    if (c.type === "audio"){
      const v = "cue" + (i + 1);
      L.push(`	-- ${asq(c.num)}: ${asq(c.name)}`);
      L.push(`	set ${v} to my addAudio(baseFolder & "/${asq(c.file)}", "${asq(c.num)}", "${asq(c.num)} ${asq(c.name)}", "${asq(c.notes)}", ${qlHasTrack()})`);
      L.push(`	try`, `		tell application id "com.figure53.QLab.5" to set isBroken to broken of ${v}`, `		if isBroken then set end of problems to "Cue ${asq(c.num)}: QLab can't open ${asq(c.file)}. Check it's in the same folder as this script, then re-target the cue to it."`, `	end try`);
      L.push(`	set audioCue to ${v}`);
      if (c.marks.length || c.last !== 1){
        L.push(`	if not (my setSlices(${v}, {${c.marks.map(m => `{${t(m.time)}, ${m.count}}`).join(", ")}}, ${c.last})) then set end of problems to "Cue ${asq(c.num)}: set the vamp slices by hand (see Cue sheet.txt)."`);
      }
    } else {
      L.push(`	my addDevamp(audioCue, "${asq(c.num)}", "${asq(c.num)} ${asq(c.name)}", "${asq(c.notes)}")`);
    }
  });
  L.push(
`	set msg to "Added ${cues.length} cue${cues.length > 1 ? "s" : ""} for ${asq(song)}. Press GO on cue ${asq(cues[0].num)} to start."`,
`	if (count of problems) > 0 then`,
`		set AppleScript's text item delimiters to return`,
`		set msg to msg & return & return & (problems as text)`,
`	end if`,
`	display dialog msg buttons {"OK"} default button 1`,
`end run`,
``,
`on findFolder()`,
`	set f to missing value`,
`	try`,
`		set mePath to POSIX path of (path to me)`,
`		set f to do shell script "dirname " & quoted form of mePath`,
`		do shell script "test -f " & quoted form of (f & "/" & (item 1 of audioFiles))`,
`	on error`,
`		set f to missing value`,
`	end try`,
`	if f is missing value then`,
`		try`,
`			set f to POSIX path of (choose folder with prompt "Choose the folder with the Pit Click files (the one containing " & (item 1 of audioFiles) & ")")`,
`			if f ends with "/" then set f to text 1 thru -2 of f`,
`		on error`,
`			return missing value`,
`		end try`,
`	end if`,
`	repeat with a in audioFiles`,
`		try`,
`			do shell script "test -f " & quoted form of (f & "/" & a)`,
`		on error`,
`			display dialog "Can't find " & a & " in that folder. Keep all the files from the zip together." buttons {"OK"} default button 1`,
`			return missing value`,
`		end try`,
`	end repeat`,
`	return f`,
`end findFolder`,
``,
`on addAudio(p, num, nm, nt, withTrack)`,
`	set theFile to (POSIX file p) as alias`,
`	tell application id "com.figure53.QLab.5" to tell front workspace`,
`		make type "Audio"`,
`		set theCue to last item of (selected as list)`,
`		set file target of theCue to theFile`,
`		try`,
`			set q number of theCue to num`,
`		end try`,
`		set q name of theCue to nm`,
`		set notes of theCue to nt`,
`		-- with a track: click (file channel 1) to output 1 only, track (channel 2) to output 2 only`,
`		-- click only: the click goes to outputs 1 and 2, so it's in both ears`,
`		try`,
`			setLevel theCue row 1 column 1 db 0`,
`			if withTrack then`,
`				setLevel theCue row 1 column 2 db -120`,
`				setLevel theCue row 2 column 1 db -120`,
`				setLevel theCue row 2 column 2 db 0`,
`			else`,
`				setLevel theCue row 1 column 2 db 0`,
`			end if`,
`		end try`,
`	end tell`,
`	return theCue`,
`end addAudio`,
``,
`on setSlices(theCue, marks, lastCount)`,
`	tell application id "com.figure53.QLab.5"`,
`		repeat with loopValue in {-1, 9999}`,
`			try`,
`				set recs to {}`,
`				repeat with m in marks`,
`					set c to item 2 of m`,
`					if c < 0 then set c to (contents of loopValue)`,
`					set end of recs to {time:(item 1 of m), playCount:c}`,
`				end repeat`,
`				set slice markers of theCue to recs`,
`				set lc to lastCount`,
`				if lc < 0 then set lc to (contents of loopValue)`,
`				set last slice play count of theCue to lc`,
`				return true`,
`			end try`,
`		end repeat`,
`	end tell`,
`	return false`,
`end setSlices`,
``,
`on addDevamp(targetCue, num, nm, nt)`,
`	tell application id "com.figure53.QLab.5" to tell front workspace`,
`		make type "Devamp"`,
`		set theDevamp to last item of (selected as list)`,
`		set cue target of theDevamp to targetCue`,
`		try`,
`			set q number of theDevamp to num`,
`		end try`,
`		set q name of theDevamp to nm`,
`		set notes of theDevamp to nt`,
`	end tell`,
`end addDevamp`, ``);
  return L.join("\n");
}
export function cueSheet(cues, song){
  const out = [`${ascii(song)} - QLab cue sheet (made with Pit Click)`, ``,
    ...(qlMix() ? [`Outputs 1 and 2 = track in stereo with the click down the centre -> the mix that needs both.`, `Never send it to FOH: the click is in it.`] : qlFOH() ? [`Output 1 = click -> band and MD in-ears. Never send it to FOH.`, `Output 2 = track -> FOH.`]
      : [`Outputs 1 and 2 = click, in both ears -> band and MD in-ears. Never send it to FOH.`, `Click only: the track was just a reference and is not in these files.`]), ``,
    `GO   Cue      What happens`, `---  -------  ------------------------------------------------------------`];
  let go = 0;
  let lastSong = null; const multi = new Set(cues.map(c => c.song)).size > 1;
  cues.forEach(c => { if (multi && c.song !== lastSong){ out.push(``, `     ${ascii(c.song)}`); lastSong = c.song; } out.push(`${String(++go).padStart(3)}  ${ascii(c.num).padEnd(7)}  ${ascii(c.what)}`); });
  out.push(``, `Vamps and safeties set to "On the MD's GO" loop in QLab until their "Leave vamp" / "End safety"`,
    `cue is pressed. Press it only while that loop is playing; pressed too early it does nothing and it`,
    `keeps going round. It always finishes the pass it's on, so the song stays in time.`,
    `Ones set to "After N times" are built into the audio exactly as set: nothing to press.`, ``,
    `Slice points (only needed if the import script couldn't set them):`);
  const sl = cues.filter(c => c.type === "audio" && (c.marks.length || c.last !== 1));
  if (!sl.length) out.push(`  none - no vamps.`);
  for (const c of sl){
    out.push(`  Cue ${ascii(c.num)} (${ascii(c.file)}, ${fmtT2(c.dur)} long):`);
    c.marks.forEach(m => out.push(`    marker at ${fmtT2(m.time)} (${m.time.toFixed(3)} s): slice before it plays ${m.count < 0 ? "forever (type a letter in QLab's play count)" : m.count}`));
    if (c.last !== 1) out.push(`    last slice plays forever`);
  }
  out.push(``, `To import: unzip into your show folder, open QLab 5 and the workspace, click the cue these`,
    `should go after, then open "Import into QLab.applescript" and press Run.`);
  return out.join("\n");
}
export function qlChans(c){
  const {sr, L, R, K} = renderChunks(c.list);
  const n = c.joinNext ? Math.round(c.list.total * sr) : L.length;   // a segue ends exactly on the bar line
  const cut = a => a.length === n ? a : a.slice(0, n);
  if (qlMix()) return {sr, ch:mixCentre(cut(L), cut(R), cut(K))};
  if (qlFOH()){ const M = new Float32Array(n); for (let i = 0; i < n; i++) M[i] = (L[i] + R[i]) * 0.5; return {sr, ch:[cut(K), M]}; }
  return {sr, ch:[cut(K)]};   // the track was only a reference: click alone
}

/* ---------------- Demo song ---------------- */
export function makeDemo(){
  const sr = 44100;
  const plan = [
    {label:"A", name:"Intro", bars:4, bpm:100, beats:4, ch:[[57,60,64],[53,57,60],[55,59,62],[52,55,59]]},
    {label:"B", name:"Verse", bars:8, bpm:100, beats:4, ch:[[57,60,64],[57,60,64],[50,53,57],[50,53,57],[53,57,60],[55,59,62],[57,60,64],[52,56,59]]},
    {label:"C", name:"Vamp", bars:2, bpm:100, beats:4, ch:[[50,53,57],[52,56,59]], vamp:true},
    {label:"D", name:"Waltz", bars:8, bpm:132, beats:3, ch:[[57,61,64],[54,57,61],[50,54,57],[52,56,59]], rampTo:104, rampBars:2},
    {label:"E", name:"Seven", bars:4, bpm:210, beats:7, den:8, groups:[2,2,3], ch:[[50,53,57],[48,52,55]], holdAfter:1.8},
    {label:"F", name:"Tag", bars:4, bpm:84, beats:4, ch:[[50,53,57],[55,59,62],[57,61,64],[50,54,57]], rampTo:56, rampBars:2},
  ];
  const offset = 0.6;
  const sections = plan.map(p => normMeter({id:uid(), label:p.label, name:p.name, bars:p.bars, bpm:p.bpm, num:p.beats, den:p.den || 4, unit:p.den === 8 ? "8" : "4", groups:p.groups, rampTo:p.rampTo || 0, rampBars:p.rampBars || 0, nudge:0, mute:false}));
  plan.forEach((p, i) => { if (p.holdAfter && sections[i + 1]) sections[i + 1].nudge = p.holdAfter * 1000; });
  // lay out the sections exactly as the tempo map will
  let t = offset; const starts = [];
  sections.forEach(sec => { t += sec.nudge / 1000; starts.push(t); t += timeMap(sec, sec.bars).dur; });
  const total = t + 2.6;
  const len = Math.ceil(total * sr), L = new Float32Array(len), R = new Float32Array(len);
  const hz = n => 440 * Math.pow(2, (n - 69) / 12);
  const add = (t, dur, fn, gl, gr) => { const a = Math.floor(t * sr), n = Math.floor(dur * sr); for (let i = 0; i < n && a + i < len; i++){ const v = fn(i / sr); L[a+i] += v * gl; R[a+i] += v * gr; } };
  const kick = t => Math.sin(2*Math.PI*(45*t + 75*(1 - Math.exp(-t*30))/30)) * Math.exp(-t*18) * 0.55;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1;
  const hat = t => { const v = rnd(); const d = v - (hat.p || 0); hat.p = v; return d * Math.exp(-t*80) * 0.09; };
  const tone = (f, a, dec) => t => (Math.sin(2*Math.PI*f*t) + 0.25*Math.sin(4*Math.PI*f*t)) * a * Math.min(1, t*40) * Math.exp(-t*dec);
  add(0, 0.55, tone(hz(76), 0.18, 4), 0.7, 0.9);  // pickup note
  plan.forEach((p, si) => {
    const sec = sections[si], tm = timeMap(sec, sec.bars), t0 = starts[si], n = sec.num;
    for (let b = 0; b < p.bars; b++){
      const chd = p.ch[b % p.ch.length], bt = t0 + tm.barT[b], bl = tm.barT[b + 1] - tm.barT[b];
      const last = b === p.bars - 1 && (p.holdAfter || si === plan.length - 1);
      chd.forEach((m, j) => add(bt, bl + (last ? (p.holdAfter || 2.4) : 0.3), tone(hz(m), 0.05, last ? 0.5 : 0.9), 0.6 + j*0.15, 0.95 - j*0.15));
      add(bt, 0.6, tone(hz(chd[0] - 24), 0.22, 3.5), 0.8, 0.8);
      const gs = []; if (p.groups){ let q = 0; p.groups.forEach(g => { gs.push(q); q += g; }); }
      for (let k = 0; k < n; k++){
        const tb = t0 + tm.pt[b * n + k], pl = tm.pt[b * n + k + 1] - tm.pt[b * n + k];
        if (p.groups){ if (k === 0) add(tb, 0.35, kick, 0.8, 0.8); if (gs.includes(k) && k) add(tb, 0.05, hat, 0.7, 0.9); add(tb, 0.04, hat, 0.3, 0.5); continue; }
        if (k === 0 || (n === 4 && k === 2)) add(tb, 0.35, kick, 0.8, 0.8);
        if (n === 3 && k > 0) chd.forEach(m => add(tb, 0.25, tone(hz(m + 12), 0.035, 9), 0.5, 0.7));
        add(tb + (p.vamp ? pl/2 : 0), 0.06, hat, 0.45, 0.75);
        if (p.vamp) add(tb, 0.2, tone(hz(chd[0] - 12 + (k % 2 ? 7 : 0)), 0.12, 8), 0.8, 0.6);
      }
    }
  });
  add(t, 2.4, tone(hz(50 - 12), 0.25, 1.2), 0.8, 0.8); [50, 54, 57, 62].forEach(m => add(t, 2.4, tone(hz(m), 0.06, 1), 0.7, 0.7));
  let pk = 0; for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0; i < len; i++){ L[i] *= 0.9 / pk; R[i] *= 0.9 / pk; }
  const trk = {name:"Demo track", sr, ch:[L, R], len, dur:len / sr, demo:true};
  computePeaks(trk);
  const project = {offset, sections, set:{...DEFAULT_SET}, arr: sections.map(s => ({id:uid(), kind:"sec", sec:s.id, repeat:s.name === "Vamp" ? 3 : 1, open:s.name === "Vamp", skipStart:0, skipEnd:0}))};
  return {track: trk, project};
}

/* ---------------- Edits that keep other sections in place ---------------- */
// Run an edit. With "Keep other sections in place" on, every section keeps its start time in the recording
// unless the edit pins it somewhere new with pin(id, time).
export function edit(fn, opts){
  const anchor = S && anchored() && !(opts && opts.free);
  const old = anchor ? startsById() : null;
  PINS = {};
  fn();
  if (anchor && PINS) reanchor(old, PINS);
  PINS = null;
  relabel();
}
export function unpin(){ PINS = null; }
