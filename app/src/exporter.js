// Everything that leaves the app: click files, QLab, CueRunner, and the project file.
// The files are built by the engine exactly as Pit Click 1 builds them; nothing is added that isn't in the song.
import * as E from "./engine.js";
import { A, hooks, SHOW, saveNow, idbGet, snapshot, mut, storeKey } from "./app.js";
import { stopIfPlaying } from "./player.js";

const toast = m => hooks.toast(m);
const enc = new TextEncoder();

/* ---------- saving a file ---------- */
let dlP = null;
function downloads(){
  if (!dlP) dlP = (async () => {
    if (window.pitDesktop) return null;
    for (let i = 0; i < 40 && !(window.claude && window.claude.use); i++) await new Promise(r => setTimeout(r, 100));
    if (!(window.claude && window.claude.use)) return null;
    try { return await window.claude.use("downloads"); } catch(e){ return null; }
  })();
  return dlP;
}
const toBuf = data => data instanceof Blob ? data.arrayBuffer() : Promise.resolve(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);
export async function save(filename, data){
  // desktop app: a normal Save dialog, and the saved file is shown in Finder / Explorer
  if (window.pitDesktop){
    try {
      const r = await window.pitDesktop.saveFile(filename, await toBuf(data));
      if (r && r.saved){ toast("Saved " + r.name); return true; }
      if (r && r.error){ toast("Couldn't save: " + r.error); return false; }
      toast("Save cancelled."); return false;
    } catch(err){ toast("Couldn't save: " + ((err && err.message) || "unknown error")); return false; }
  }
  const dl = await downloads();
  if (!dl){
    try {
      const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
      const a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000); toast("Saved " + filename); return true;
    } catch(e){ toast("Couldn't save the file in this browser."); return false; }
  }
  try { await dl.save({ filename, data }); toast("Saved " + filename); return true; }
  catch(err){ if (err && err.code === "declined") toast("Save cancelled."); else toast("Couldn't save: " + ((err && err.message) || "unknown error")); return false; }
}

/* ---------- click files ---------- */
const baseName = () => ((A.track && A.track.name) || "show").replace(/[\\/:*?"<>|]+/g, "-");
export async function exportFiles(want){
  if (!A.track || !A.S.arr.length) return toast("Nothing to export yet.");
  if (!Object.values(want).some(Boolean)) return toast("Tick at least one file to export.");
  stopIfPlaying();
  await hooks.busy("Rendering the song…");
  try {
    const r = E.build("show", true), { sr, L, R, K } = E.renderChunks(r), base = baseName(), files = [];
    if (want.click) files.push({ name: `${base} - click.wav`, data: E.wav24([K], sr) });
    if (want.split){ const M = new Float32Array(L.length); for (let i = 0; i < M.length; i++) M[i] = (L[i] + R[i]) * 0.5; files.push({ name: `${base} - click L track R.wav`, data: E.wav24([K, M], sr) }); }
    if (want.mix) files.push({ name: `${base} - track and click.wav`, data: E.wav24(E.mixCentre(L, R, K), sr) });
    if (want.track) files.push({ name: `${base} - track edited.wav`, data: E.wav24([L, R], sr) });
    if (want.midi) files.push({ name: `${base} - click.mid`, data: E.midiFile(r) });
    files.push({ name: `${base} - running order.txt`, data: enc.encode(E.runSheet(r)) });
    const blob = E.zip(files); hooks.busy("");
    await save(`${base} click.zip`, blob);
  } catch(err){ hooks.busy(""); toast("Export failed: " + err.message); }
}

/* ---------- cue plans: this song, or every song in show order ---------- */
// this song's cues, with each audio cue's channels rendered
function songCues(){
  const cues = E.qlabPlan(), audio = [];
  for (const c of cues){ if (c.type !== "audio") continue; const r = E.qlChans(c); audio.push({ cue: c, ch: r.ch, sr: r.sr }); }
  return { cues, audio, title: E.qlSong() };
}
// every song in order. A song that flows into the next is joined to it in one audio cue,
// so the next song starts exactly on time with nothing to press. (Pit Click 1's whole-show export.)
async function showCues(){
  saveNow();
  const keep = { track: A.track, S: A.S, cur: SHOW.cur }, mode = A.S.set.qlTrack, first = Math.max(0, parseInt(A.S.set.qlNum, 10) || 1);
  const all = [], audio = [], fails = []; let pend = null;
  const finish = () => { if (!pend) return; const c = pend.cue; c.file = `${c.num} - ${E.fileSafe(c.name)}.wav`; audio.push(pend); pend = null; };
  try {
    for (let k = 0; k < SHOW.songs.length; k++){
      const sg = SHOW.songs[k];
      await hooks.busy(`Building song ${k + 1} of ${SHOW.songs.length}: ${sg.name}…`);
      let track, S;
      if (keep.cur === sg.id && keep.track && !keep.track.demo){ track = keep.track; S = keep.S; }
      else {
        let f = null; try { f = await idbGet("song:" + sg.id); } catch(e){}
        if (!f || !f.data){ fails.push(sg.name); finish(); continue; }
        track = await hooks.decode(f.data.slice(0), f.name);
        let sv = null; try { sv = JSON.parse(localStorage.getItem("pitclick:" + track.name + ":" + Math.round(track.dur)) || "null"); } catch(e){}
        S = { offset: 0, sections: [], arr: [], set: { ...E.DEFAULT_SET } };
        E.use(S, track);
        if (sv){ Object.assign(S, sv); S.set = { ...E.DEFAULT_SET, ...sv.set }; E.normAll(); }
      }
      E.use(S, track);
      if (!S.arr.length){ fails.push(sg.name); finish(); continue; }
      const own = S.set.qlTrack; S.set.qlTrack = mode;
      const prev = SHOW.songs[k - 1], next = SHOW.songs[k + 1];
      const cues = E.qlabPlan({ base: String(first + k), song: (S.set.qlName || "").trim() || track.name, joinIn: !!(prev && prev.flows && pend), joinOut: !!(sg.flows && next) });
      for (const c of cues){
        if (c.type !== "audio"){ all.push(c); continue; }
        const r = E.qlChans(c);
        if (c.joinPrev && pend){
          // join onto the previous song's last cue: same cue, the audio carries straight on
          const a = pend.cue, off = a.dur;
          if (a.last !== 1 || c.marks.length || c.last !== 1) a.marks.push({ time: off, count: a.last });   // a slice point at the join
          for (const m of c.marks) a.marks.push({ time: m.time + off, count: m.count });
          a.last = c.last; a.dur += c.dur; a.name = `${a.name} > ${c.name}`;
          a.what += ` Flows straight into ${c.song}: nothing to press.`;
          a.notes += ` Flows straight into ${c.song} in the same cue.`;
          pend.ch = pend.ch.map((x, i) => { const y = r.ch[i], z = new Float32Array(x.length + y.length); z.set(x); z.set(y, x.length); return z; });
          a.joinNext = c.joinNext;
          for (const d of cues) if (d.target === c.num) d.target = a.num;
          if (!c.joinNext) finish();
          continue;
        }
        finish();
        all.push(c); pend = { cue: c, ch: r.ch, sr: r.sr };
        if (!c.joinNext) finish();
      }
      S.set.qlTrack = own;
    }
    finish();
  } finally { E.use(keep.S, keep.track); }
  return { cues: all, audio, fails, title: "Show", mode };
}
async function plan(whole){
  stopIfPlaying();
  if (whole) return showCues();
  await hooks.busy("Building the cues…");
  return songCues();
}

/* ---------- QLab ---------- */
export async function exportQlab(whole){
  if (!A.track || !A.S.arr.length) return toast("Nothing to export yet.");
  try {
    const p = await plan(whole);
    if (!p.cues.length){ hooks.busy(""); return toast("Nothing to export yet."); }
    const files = p.audio.map(a => ({ name: a.cue.file, data: E.wav24(a.ch, a.sr) }));
    const prev = A.S.set.qlTrack; if (p.mode) A.S.set.qlTrack = p.mode;
    files.push({ name: "Import into QLab.applescript", data: enc.encode(E.qlabScript(p.cues, p.title)) });
    files.push({ name: "Cue sheet.txt", data: enc.encode(E.cueSheet(p.cues, p.title)) });
    A.S.set.qlTrack = prev;
    const blob = E.zip(files); hooks.busy(""); hooks.render();
    if (p.fails && p.fails.length) toast(`Left out (no tempo map or audio on this computer): ${p.fails.join(", ")}`);
    await save(`${E.fileSafe(p.title)} - QLab.zip`, blob);
  } catch(err){ hooks.busy(""); hooks.render(); toast("Export failed: " + err.message); }
}

/* ---------- CueRunner ---------- */
// The same cues as QLab, as a CueRunner show file. A vamp that waits for the MD is a looping slice of its
// audio cue, with a Devamp cue to leave it: CueRunner finishes the pass it's on and plays on. Set numbers
// of times are already in the audio, exactly as rehearsed. A cue with one vamp also gets plain loop in and
// loop out points, so CueRunner builds from before slice loops still play it right.
// The vamps each audio cue waits on, in seconds from the top of its file
export function loopsOf(c){
  const out = []; let prev = 0;
  for (const m of c.marks){ if (m.count === -1) out.push([prev, m.time]); prev = m.time; }
  if (c.last === -1) out.push([prev, c.dur]);
  return out;
}
function routeFor(mode){
  // click only: one channel to both ears. FOH: click out 1, track out 2. Mix: stereo on 1 and 2.
  return mode === "foh" || mode === "mix" ? [[1], [2]] : [[1, 2]];
}
export function cueRunnerShow(cues, title, mode, fileOf){
  const out = [], route = routeFor(mode);
  for (const c of cues){
    if (c.type === "audio"){
      const loops = loopsOf(c), one = loops.length === 1 ? loops[0] : null;
      out.push({ number: c.num, name: c.name, kind: "audio", file: fileOf(c), route,
        loop: !!one, loop_in: one ? +one[0].toFixed(6) : 0, loop_out: one ? +one[1].toFixed(6) : 0,
        slices: loops.length ? c.marks.map(m => +m.time.toFixed(6)) : [],
        slice_counts: loops.length ? [...c.marks.map(m => m.count), c.last] : [],
        duration_ms: Math.round(c.dur * 1000), notes: c.notes });
    } else {
      out.push({ number: c.num, name: c.name, kind: "devamp", target: c.target, notes: c.notes });
    }
  }
  return {
    format_version: 3, name: title,
    cue_lists: [{ name: "Main Cue List", kind: "list", cues: out }], active_list: 0, cues: out,
    audio_patches: [{ name: "Patch 1", device: "", channels: 2 }],
  };
}
const manyNote = many => many.length ? ` ${many.join(", ")} ${many.length > 1 ? "have" : "has"} two vamps in one cue: these need the CueRunner update with slice loops.` : "";
export async function exportCueRunner(whole){
  if (!A.track || !A.S.arr.length) return toast("Nothing to export yet.");
  try {
    const p = await plan(whole);
    if (!p.cues.length){ hooks.busy(""); return toast("Nothing to export yet."); }
    // two vamps waiting for GO in one cue need CueRunner with slice loops
    const many = p.audio.filter(a => loopsOf(a.cue).length > 1).map(a => a.cue.name);
    const mode = p.mode || A.S.set.qlTrack, folder = E.fileSafe(p.title) + " - CueRunner";
    const audio = p.audio.map(a => ({ name: a.cue.file, data: E.wav24(a.ch, a.sr) }));
    // desktop app: write the folder straight to disk, so the show file can point at the audio exactly
    if (window.pitDesktop && window.pitDesktop.saveFolder){
      const r = await window.pitDesktop.saveFolder(folder, await Promise.all(audio.map(async f => ({ name: "Audio/" + f.name, data: await toBuf(f.data) }))));
      if (!r || !r.saved){ hooks.busy(""); hooks.render(); return toast(r && r.error ? "Couldn't save: " + r.error : "Save cancelled."); }
      const sep = r.sep || "/";
      const show = cueRunnerShow(p.cues, p.title, mode, c => r.path + sep + "Audio" + sep + c.file);
      await window.pitDesktop.writeFile(r.path + sep + E.fileSafe(p.title) + ".cuerunner.json", enc.encode(JSON.stringify(show, null, 2)).buffer);
      hooks.busy(""); hooks.render();
      if (p.fails && p.fails.length) toast(`Left out (no tempo map or audio on this computer): ${p.fails.join(", ")}`);
      else toast(`Saved ${folder}. Open ${E.fileSafe(p.title)}.cuerunner.json in CueRunner.` + manyNote(many));
      return;
    }
    const show = cueRunnerShow(p.cues, p.title, mode, c => "Audio/" + c.file);
    const files = audio.map(f => ({ name: "Audio/" + f.name, data: f.data }));
    files.push({ name: E.fileSafe(p.title) + ".cuerunner.json", data: enc.encode(JSON.stringify(show, null, 2)) });
    const prev = A.S.set.qlTrack; A.S.set.qlTrack = mode;
    files.push({ name: "Cue sheet.txt", data: enc.encode(E.cueSheet(p.cues, p.title)) });
    A.S.set.qlTrack = prev;
    const blob = E.zip(files); hooks.busy(""); hooks.render();
    if (p.fails && p.fails.length) toast(`Left out (no tempo map or audio on this computer): ${p.fails.join(", ")}`);
    if (await save(`${folder}.zip`, blob) && many.length) toast(manyNote(many).trim());
  } catch(err){ hooks.busy(""); hooks.render(); toast("Export failed: " + err.message); }
}

/* ---------- project file ---------- */
export function saveProject(){
  const data = JSON.stringify({ app: "pit-click", version: 1, track: A.track ? A.track.name : "", duration: A.track ? A.track.dur : 0, ...JSON.parse(snapshot()) }, null, 2);
  save(`${(A.track && A.track.name) || "show"} click map.json`, data);
}
export async function openProject(file){
  try {
    const o = JSON.parse(await file.text());
    if (!Array.isArray(o.sections) || !Array.isArray(o.arr)) throw new Error("bad");
    if (A.track && o.track && o.track !== A.track.name) toast(`That project was made for “${o.track}”. Applied anyway.`);
    mut(() => { E.unpin(); A.S.offset = +o.offset || 0; A.S.sections = o.sections; A.S.arr = o.arr; A.S.set = { ...E.DEFAULT_SET, ...o.set }; E.normAll(); A.sel = (A.S.arr[0] || {}).id; }, { free: true });
  } catch(e){ toast("That isn't a Pit Click project file."); }
}
