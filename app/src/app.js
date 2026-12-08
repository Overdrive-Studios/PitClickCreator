// App state for Pit Click 2: the open song, the selection, undo, saving, and the show's list of songs.
// The engine decides what plays; this module decides what is open and keeps it safe.
// Storage keys are the same as Pit Click 1, so songs and maps made in v1 open here unchanged.
import * as E from "./engine.js";

export const A = {
  track: null, S: null,           // the open song's audio and project (the engine works on these)
  playhead: 0,                    // seconds on the song timeline
  sel: null, multi: new Set(),    // selected part (running-order entry id) and any extra picked parts
  zoom: 1, locked: false,
  hist: [], redo: [], taps: [],
  selectMode: false,
};
// screen hooks, filled in by the interface (keeps this module free of screen code)
export const hooks = { toast(){}, busy: async () => {}, stop(){}, render(){}, decode: null, playState(){}, position(){} };

/* ---------- changes ---------- */
let TL = null;
export function tl(){ return TL || (TL = E.build("show")); }
export function invalidate(){ TL = null; }
export function changed(){ invalidate(); hooks.render(); }
export function setSong(track, S){ A.track = track; A.S = S; E.use(S, track); invalidate(); }

export const snapshot = () => E.snapshot();
// every edit goes through here: undo point, keep-in-place anchoring, save, redraw
export function mut(fn, opts){
  if (A.locked){ hooks.toast("The show is locked. Press Unlock to make changes."); hooks.render(); return; }
  if (!A.S) return;
  A.hist.push(snapshot()); if (A.hist.length > 100) A.hist.shift(); A.redo.length = 0;
  E.edit(fn, opts);
  saveLocal(); hooks.stop(); changed();
}
function restore(json){ Object.assign(A.S, JSON.parse(json)); E.normAll(); saveLocal(); hooks.stop(); changed(); }
export function undo(){
  if (A.locked) return hooks.toast("The show is locked. Press Unlock to make changes.");
  if (!A.hist.length) return hooks.toast("Nothing to undo");
  A.redo.push(snapshot()); restore(A.hist.pop()); hooks.toast("Undone");
}
export function redoIt(){
  if (A.locked || !A.redo.length) return;
  A.hist.push(snapshot()); restore(A.redo.pop()); hooks.toast("Redone");
}

/* ---------- timeline helpers ---------- */
export function liveChunks(){
  const live = tl().filter(c => !(c.open && c.pass > 0)).map(c => Object.assign({}, c, { rt: c.t }));
  for (let i = 0; i < live.length; i++){
    const a = live[i - 1], c = live[i];
    c.contPrev = !!(a && a.src != null && c.src != null && !a.open && !c.goStart && Math.abs(a.src + a.dur - c.src) < 1e-4);
    if (a) a.contNext = c.contPrev;
  }
  return live;
}
export function chunkAt(t){ const r = tl(); for (const c of r) if (t < c.t + c.dur) return c; return r[r.length - 1] || null; }
export function srcAtRT(t){ const c = chunkAt(t); if (!c) return t; return c.src != null ? c.src + (t - c.t) : null; }
export const entById = id => A.S && A.S.arr.find(e => e.id === id);
export const selEntry = () => entById(A.sel);
export function selSection(){ const e = selEntry(); return e && e.kind === "sec" ? E.secById(e.sec) : null; }
export function select(id, keepMulti){ A.sel = id; if (!keepMulti) A.multi.clear(); hooks.render(); }
// the bar numbers each running-order entry covers in the song
export function spans(){
  const sp = {};
  for (const c of tl()){ if (c.ent == null || c.bars == null || c.kind === "gap") continue; const o = sp[c.ent] || (sp[c.ent] = { a: c.bar, b: c.bar + c.bars - 1, t: c.t, end: c.t + c.dur }); o.b = Math.max(o.b, c.bar + c.bars - 1); o.end = Math.max(o.end, c.t + c.dur); }
  return sp;
}

/* ---------- saving ---------- */
const LS = {
  get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } },
  set(k, v){ try { localStorage.setItem(k, v); } catch(e){} },
};
try { A.locked = LS.get("pitclick:locked") === "1"; } catch(e){}
export function setLocked(v){ A.locked = v; LS.set("pitclick:locked", v ? "1" : "0"); hooks.render(); }
export function storeKey(){ return A.track ? "pitclick:" + A.track.name + ":" + Math.round(A.track.dur) : null; }
export function saveNow(){
  clearTimeout(saveLocal.h);
  if (!A.track || !A.S) return;
  const k = storeKey(); if (k && !A.track.demo) LS.set(k, snapshot());
  LS.set("pitclick:session", JSON.stringify({ demo: !!A.track.demo, name: A.track.name, dur: A.track.dur, project: JSON.parse(snapshot()), playhead: A.playhead, zoom: A.zoom, sel: A.sel }));
}
export function saveLocal(){ clearTimeout(saveLocal.h); saveLocal.h = setTimeout(saveNow, 300); }
export function loadLocal(){ const k = storeKey(); const v = k && LS.get(k); try { return v ? JSON.parse(v) : null; } catch(e){ return null; } }
export function session(){ try { return JSON.parse(LS.get("pitclick:session") || "null"); } catch(e){ return null; } }

// the audio itself lives in IndexedDB so the show reopens after a restart
function idb(){
  return idb.p || (idb.p = new Promise((res, rej) => {
    try { const r = indexedDB.open("pitclick", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }
    catch(e){ rej(e); }
  }));
}
export async function idbPut(k, v){ const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put(v, k); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); }
export async function idbGet(k){ const db = await idb(); return new Promise((res, rej) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
export async function idbDel(k){ const db = await idb(); return new Promise(res => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").delete(k); tx.oncomplete = res; tx.onerror = res; }); }

/* ---------- the show: every song in order ---------- */
export let SHOW = { songs: [], cur: null };
try { const o = JSON.parse(LS.get("pitclick:show") || "null"); if (o && Array.isArray(o.songs)) SHOW = { songs: o.songs, cur: o.cur || null }; } catch(e){}
export function saveShow(){ LS.set("pitclick:show", JSON.stringify(SHOW)); }
export const songIdx = id => SHOW.songs.findIndex(x => x.id === id);
export const curSong = () => SHOW.songs[songIdx(SHOW.cur)] || null;

// open decoded audio: bring back its saved map, or find the tempo for a new one
export async function openAudio(ab, fileName){
  const track = await hooks.decode(ab, fileName);
  A.hist.length = 0; A.redo.length = 0; A.taps = []; A.playhead = 0; A.multi.clear();
  const S = { offset: 0, sections: [], arr: [], set: { ...E.DEFAULT_SET } };
  setSong(track, S);
  const saved = loadLocal();
  if (saved){
    Object.assign(S, saved); S.set = { ...E.DEFAULT_SET, ...saved.set }; E.normAll();
    if (S.sections.length && !S.arr.some(e => !e.skip && (e.kind === "click" || E.secById(e.sec)))) S.arr = E.defaultArr();
    if (S.sections.length){ A.sel = (S.arr[0] || {}).id || null; invalidate(); return true; }
  }
  await detectWhole();
  A.hist.length = 0;
  return false;
}
// a new track: one section from bar 1 at the detected tempo
export async function detectWhole(){
  const S = A.S, track = A.track;
  await hooks.busy("Finding the tempo…");
  let r = null; try { r = E.detectTempo(0, track.dur); } catch(e){ r = null; }
  hooks.busy("");
  const bpm = r ? r.bpm : 120, bd = 60 / bpm;
  let first = 0;
  if (r){ first = r.beat + Math.ceil((r.firstOnset - r.beat - 0.06) / bd) * bd; if (first < 0) first += bd; }
  const bars = Math.max(1, Math.floor((track.dur - first) / (bd * 4) + 0.25));
  E.unpin();
  S.offset = +first.toFixed(4);
  S.sections = [E.normMeter({ id: E.uid(), label: "A", name: "From the top", bars, bpm, num: 4, den: 4, unit: "4", nudge: 0, mute: false })];
  S.arr = E.defaultArr(); A.sel = S.arr[0].id;
  invalidate(); saveLocal(); hooks.render();
  if (r) hooks.toast(`Found ♩ = ${E.fmtBpm(bpm)}. Drag bar 1 onto the first hit, then split at each change of tempo or time signature.`);
  else hooks.toast("Couldn't hear a steady beat, so it's set to ♩ = 120 in 4/4. Type the tempo, or tap along with T.");
}

export async function addSongs(list){
  const files = [...(list || [])]; if (!files.length) return;
  if (A.locked) return hooks.toast("The show is locked. Press Unlock to add songs.");
  hooks.stop(); saveNow();
  let pos = SHOW.cur ? songIdx(SHOW.cur) + 1 : SHOW.songs.length, added = 0; const bad = [];
  for (const f of files){
    await hooks.busy(`Adding ${f.name}${files.length > 1 ? ` (${added + bad.length + 1} of ${files.length})` : ""}…`);
    try {
      const ab = await f.arrayBuffer(), id = E.uid();
      let kept = true; try { await idbPut("song:" + id, { name: f.name, data: ab.slice(0) }); } catch(e){ kept = false; }
      const known = await openAudio(ab, f.name);
      SHOW.songs.splice(pos++, 0, { id, name: A.track.name, dur: A.track.dur, flows: false });
      SHOW.cur = id; saveShow(); saveNow(); added++;
      if (!kept) hooks.toast(`Couldn't keep a copy of ${f.name} on this computer. Its map is saved; add the file again after a restart.`);
      if (known && files.length === 1) hooks.toast("Restored your saved map for this track.");
    } catch(err){ bad.push(f.name); }
  }
  hooks.busy(""); changed();
  if (bad.length) hooks.toast(`Couldn't read ${bad.join(", ")}. Try WAV, MP3, M4A or FLAC.`);
  else if (added > 1) hooks.toast(`Added ${added} songs. Drag them into show order and mark any that flow into the next.`);
}
export async function switchSong(id){
  if (id === SHOW.cur && A.track && !A.track.demo) return;
  const sg = SHOW.songs[songIdx(id)]; if (!sg) return;
  hooks.stop(); saveNow();
  await hooks.busy("Opening " + sg.name + "…");
  let f = null; try { f = await idbGet("song:" + id); } catch(e){}
  if (!f || !f.data){ hooks.busy(""); hooks.toast(`This computer no longer has the audio for “${sg.name}”. Add the file again and its map comes back with it.`); return; }
  try { await openAudio(f.data, f.name); } catch(e){ hooks.busy(""); hooks.toast("Couldn't open " + sg.name + "."); return; }
  SHOW.cur = id; saveShow(); hooks.busy(""); changed(); saveNow();
}
export async function removeSong(id){
  if (A.locked) return hooks.toast("The show is locked. Press Unlock to make changes.");
  const i = songIdx(id); if (i < 0) return;
  const sg = SHOW.songs[i]; SHOW.songs.splice(i, 1); idbDel("song:" + id);
  if (SHOW.songs[i - 1] && !SHOW.songs[i]) SHOW.songs[i - 1].flows = false;
  if (SHOW.cur === id){
    const nx = SHOW.songs[i] || SHOW.songs[i - 1];
    SHOW.cur = null; saveShow();
    if (nx) await switchSong(nx.id); else openDemo();
  } else { saveShow(); hooks.render(); }
  hooks.toast(`Removed “${sg.name}” from the show.`);
}
export function moveSong(from, to){
  if (A.locked) return hooks.toast("The show is locked. Press Unlock to make changes.");
  if (to < 0 || to >= SHOW.songs.length || from === to) return;
  const [x] = SHOW.songs.splice(from, 1); SHOW.songs.splice(to, 0, x);
  SHOW.songs[SHOW.songs.length - 1].flows = false;
  saveShow(); hooks.render();
}
export function toggleFlow(id){
  if (A.locked) return hooks.toast("The show is locked. Press Unlock to make changes.");
  const sg = SHOW.songs[songIdx(id)]; if (!sg) return; sg.flows = !sg.flows; saveShow(); hooks.render();
}
export function openDemo(){
  hooks.stop(); saveNow(); SHOW.cur = null; saveShow();
  const d = E.makeDemo(); setSong(d.track, d.project);
  A.hist.length = 0; A.redo.length = 0; A.playhead = 0; A.sel = d.project.arr[0].id; A.multi.clear();
  setTimeout(saveNow, 0); changed();
}
