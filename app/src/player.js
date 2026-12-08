// Playback: Web Audio scheduling of the track and the click, with GO for vamps, safeties and Wait-for-GO points.
// The scheduling and GO logic is Pit Click 1's, unchanged; only the screen updates go through hooks.
import * as E from "./engine.js";
import { A, hooks, tl, liveChunks, saveLocal } from "./app.js";

let actx = null, trackBus, clickBus, trackPan, clickPan;
export function ac(){
  if (!actx){
    actx = new (window.AudioContext || window.webkitAudioContext)();
    trackBus = actx.createGain(); clickBus = actx.createGain();
    trackPan = actx.createStereoPanner(); clickPan = actx.createStereoPanner();
    trackBus.connect(trackPan).connect(actx.destination);
    clickBus.connect(clickPan).connect(actx.destination);
    applyMix();
  }
  return actx;
}
export function applyMix(){
  const S = A.S; if (!actx || !S) return;
  trackBus.gain.value = S.set.trackVol; clickBus.gain.value = S.set.clickVol;
  // click and track split left/right only while the track can be heard; click on its own sits in both ears
  const split = S.set.split && S.set.trackVol > 0.001;
  trackPan.pan.value = split ? 1 : 0; clickPan.pan.value = split ? -1 : 0;
}
export async function decode(ab, fileName){
  const buf = await new Promise((res, rej) => ac().decodeAudioData(ab, res, rej));
  const ch = []; for (let i = 0; i < Math.min(2, buf.numberOfChannels); i++) ch.push(buf.getChannelData(i));
  const track = { name: fileName.replace(/\.[^.]+$/, ""), sr: buf.sampleRate, ch, len: buf.length, dur: buf.duration, buf };
  E.computePeaks(track);
  return track;
}
const clickCache = {};
function clickBufs(){
  const c = ac(); const k = c.sampleRate + "|" + A.S.set.sound;
  if (!clickCache[k]){
    const smp = E.clickSamples(c.sampleRate, A.S.set.sound); const o = {};
    for (const n in smp){ const b = c.createBuffer(1, smp[n].length, c.sampleRate); b.copyToChannel(smp[n], 0); o[n] = b; }
    clickCache[k] = o;
  }
  return clickCache[k];
}
function trackBuf(){
  const track = A.track; if (!track) return null;
  if (!track.buf){
    const c = ac(); const b = c.createBuffer(track.ch.length, track.len, track.sr);
    track.ch.forEach((d, i) => b.copyToChannel(d, i)); track.buf = b;
  }
  return track.buf;
}
// play one click sound now (for trying the click sounds)
export function previewClick(){ const c = ac(); c.resume(); const cb = clickBufs(); [0, 0.5, 1, 1.5].forEach((t, i) => { const n = c.createBufferSource(); n.buffer = cb[i ? "beat" : "acc"]; n.connect(clickBus); n.start(c.currentTime + 0.05 + t * 0.5); }); }

export let P = null;
let pumpTimer = null, rafId = null;
export const playing = () => !!P;
export function play(){
  const S = A.S; if (!S) return;
  if (P) stop();
  const c = ac(); c.resume();
  trackBuf(); clickBufs(); applyMix();
  const live = liveChunks(); if (!live.length) return;
  let from = A.playhead;
  if (from >= tl().total - 0.01) from = 0;
  // map the song position to a live chunk (passes of a vamp that waits for GO collapse to the first)
  let idx = -1, within = 0;
  for (let i = 0; i < live.length; i++){
    const L = live[i];
    const span = L.open ? (L.dur * L.passes) : L.dur;
    if (from < L.rt + span - 1e-6){ idx = i; within = (from - L.rt) % L.dur; break; }
  }
  if (idx < 0){ idx = 0; within = 0; }
  // each playback gets its own output gates; stop() disconnects them so nothing can keep sounding
  const tOut = c.createGain(), cOut = c.createGain(); tOut.connect(trackBus); cOut.connect(clickBus);
  P = { live, idx, within: Math.max(0, within), when: c.currentTime + 0.08, nodes: new Set(), sched: [], go: false, passNo: 0, endAt: null, tOut, cOut, released: live[idx], waiting: null };
  if (S.set.straight){
    P.straight = true;
    let k = idx, lead = 0; while (P.live[k] && P.live[k].src == null){ lead += P.live[k].dur - (k === idx ? P.within : 0); k++; }
    const L0 = P.live[k], tb = trackBuf();
    if (L0 && tb){
      const off = Math.max(0, L0.src + (k === idx ? P.within : 0)), at = P.when + lead;
      if (off < A.track.dur){
        const n = c.createBufferSource(); n.buffer = tb; const g = c.createGain(); n.connect(g); g.connect(P.tOut);
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(1, at + 0.004);
        n.start(at, off); P.nodes.add(n); n.onended = () => P && P.nodes.delete(n);
      }
    }
  }
  pump(); pumpTimer = setInterval(pump, 25);
  hooks.playState(true);
  loop();
}
function pump(){
  if (!P) return;
  const c = actx;
  while (P.when < c.currentTime + 0.3){
    const ch = P.live[P.idx];
    if (!ch){ if (P.endAt == null) P.endAt = P.when; break; }
    // a Wait-for-GO point: stop feeding audio until GO is pressed
    if (ch.goStart && P.released !== ch){ P.waiting = ch; break; }
    // a vamp decides whether to go round again at the moment the next pass would start,
    // so GO pressed at any point during a pass leaves at the end of that same pass
    if (ch.open && P.passNo > 0 && P.go){ P.go = false; P.idx++; P.passNo = 0; continue; }
    // a safety plays all its passes unless GO was pressed: then the remaining passes are skipped
    if (ch.safety && ch.pass > 0 && P.go){ P.go = false; const e0 = ch.ent; while (P.live[P.idx] && P.live[P.idx].safety && P.live[P.idx].ent === e0 && P.live[P.idx].pass > 0) P.idx++; P.passNo = 0; continue; }
    const nodes = schedule(ch, P.when, P.within);
    P.sched.push({ ch, at: P.when - P.within, start: P.when, pass: P.passNo, nodes });
    if (P.sched.length > 6) P.sched.shift();
    P.when += ch.dur - P.within; P.within = 0;
    if (ch.open) P.passNo++;
    else { P.idx++; P.passNo = 0; }
  }
}
function schedule(ch, when, within){
  const c = actx, made = [], track = A.track;
  const keep = n => { const set = P.nodes; set.add(n); made.push(n); n.onended = () => set.delete(n); };
  const tb = trackBuf();
  if (ch.src != null && tb && !P.straight){
    let sp = ch.src + within, w = when, d = ch.dur - within;
    if (sp < 0){ w -= sp; d += sp; sp = 0; }
    if (d > 0.002 && sp < track.dur){
      const n = c.createBufferSource(); n.buffer = tb;
      const g = c.createGain(); n.connect(g); g.connect(P.tOut);
      const F = 0.004, fi = within > 0 || !ch.contPrev, fo = ch.open || !ch.contNext;
      g.gain.setValueAtTime(fi ? 0 : 1, w); if (fi) g.gain.linearRampToValueAtTime(1, w + F);
      if (fo){ g.gain.setValueAtTime(1, w + d - F); g.gain.linearRampToValueAtTime(0, w + d); }
      n.start(w, sp, fo ? d : d + 0.01);
      keep(n);
    }
  }
  const cb = clickBufs();
  for (const [t, k] of E.beatsOf(ch)){
    if (t < within - 1e-6) continue;
    const n = c.createBufferSource(); n.buffer = cb[k]; n.connect(P.cOut);
    n.start(when + t - within); keep(n);
  }
  return made;
}
export function stop(){
  clearInterval(pumpTimer); cancelAnimationFrame(rafId);
  if (!P) return;
  const p = P; P = null; saveLocal();
  try { const t = actx.currentTime; p.tOut.gain.setValueAtTime(p.tOut.gain.value, t); p.tOut.gain.linearRampToValueAtTime(0, t + 0.01); p.cOut.gain.setValueAtTime(0, t); } catch(e){}
  for (const n of p.nodes){ try { n.stop(); } catch(e){} }
  setTimeout(() => { try { p.tOut.disconnect(); p.cOut.disconnect(); } catch(e){} }, 30);
  hooks.playState(false); hooks.position(null);
}
export function stopIfPlaying(){ if (P) stop(); }
export function livePos(){
  if (!P) return null;
  const now = actx.currentTime;
  let cur = null;
  for (const s of P.sched) if (s.at <= now) cur = s;
  if (!cur) return { rt: P.sched[0] ? P.sched[0].ch.rt : A.playhead, ch: P.sched[0] && P.sched[0].ch, within: 0, pass: 0, waiting: P.waiting };
  const within = Math.min(now - cur.at, cur.ch.dur);
  if (cur.ch.inserted) return { rt: cur.ch.rt, ch: cur.ch, within, pass: 0, waiting: P.waiting, go: P.go };
  const rt = cur.ch.open ? cur.ch.rt + Math.min(cur.pass, cur.ch.passes - 1) * cur.ch.dur + within : cur.ch.rt + within;
  return { rt, ch: cur.ch, within, pass: cur.pass, waiting: P.waiting, go: P.go };
}
function loop(){
  if (!P) return;
  const lp = livePos();
  if (lp){ A.playhead = lp.rt; hooks.position(lp); }
  if (P.endAt != null && actx.currentTime >= P.endAt){ A.playhead = 0; stop(); hooks.render(); return; }
  rafId = requestAnimationFrame(loop);
}
export function goPress(){
  if (!P){ play(); return; }
  if (P.waiting){
    // carry on from a Wait-for-GO point: count-in in the click, then the next part
    const ch = P.waiting; P.waiting = null; P.released = ch;
    P.when = Math.max(actx.currentTime + 0.06, P.when);
    const lc = E.ciChunk(ch, { inserted: true, rt: ch.rt, contPrev: false, contNext: false });
    if (lc) P.live.splice(P.idx, 0, lc);
    pump(); hooks.position(livePos()); return;
  }
  const now = actx.currentTime, lp0 = livePos();
  // GO on a safety's last pass has nothing left to skip; don't let it carry on to the next vamp
  if (lp0 && lp0.ch && lp0.ch.safety && lp0.ch.pass === lp0.ch.passes - 1){ hooks.toast("That's already the last time through."); return; }
  P.go = true;
  // GO in the last moments of a pass: the next pass may already be queued. Pull it back out.
  const k = P.sched.findIndex(e => (e.ch.open || e.ch.safety) && (e.ch.open ? e.pass : e.ch.pass) > 0 && e.at > now + 0.005);
  if (k >= 0){
    const e = P.sched[k];
    for (const x of P.sched.slice(k)) for (const n of x.nodes){ try { n.stop(); } catch(err){} P.nodes.delete(n); }
    P.sched.splice(k);
    P.idx = P.live.indexOf(e.ch); P.passNo = e.ch.open ? e.pass : 0; P.when = e.at; P.within = 0;
    pump();
  }
  hooks.position(livePos());
}
// tap tempo: taps are recorded against the recording while it plays
export function tap(){
  if (!P){ hooks.toast("Start playback, then tap along on the beat with T."); return false; }
  const lp = livePos(); if (!lp || !lp.ch || lp.ch.src == null) return false;
  const t = lp.ch.src + lp.within - (actx.outputLatency || 0);
  if (A.taps.length && t < A.taps[A.taps.length - 1]) A.taps = [];
  A.taps.push(t); return true;
}
export function tapFit(){
  const taps = A.taps; if (taps.length < 4) return null;
  const d = []; for (let i = 1; i < taps.length; i++) d.push(taps[i] - taps[i - 1]);
  const med = d.slice().sort((a, b) => a - b)[d.length >> 1];
  const ks = taps.map(t => Math.round((t - taps[0]) / med));
  const n = taps.length, mk = ks.reduce((a, b) => a + b) / n, mt = taps.reduce((a, b) => a + b) / n;
  let num = 0, den = 0; for (let i = 0; i < n; i++){ num += (ks[i] - mk) * (taps[i] - mt); den += (ks[i] - mk) ** 2; }
  const slope = num / den; return { bpm: 60 / slope, first: mt - slope * mk };
}
