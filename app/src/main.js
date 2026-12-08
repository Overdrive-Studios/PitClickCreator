// Pit Click 2: start-up. Wires the engine, playback and screen together and reopens the last show.
import * as E from "./engine.js";
import { A, hooks, SHOW, songIdx, saveShow, session, idbGet, idbPut, openAudio, openDemo, setSong, tl, snapshot, invalidate } from "./app.js";
import * as PL from "./player.js";
import * as UI from "./ui.js";

Object.assign(hooks, {
  toast: UI.toast, busy: UI.busy, stop: PL.stopIfPlaying, render: UI.render, decode: PL.decode,
  playState: UI.playState, position: UI.position,
});
E.onNotice(UI.toast);
UI.wire();

// bring back the playhead, zoom and selection from last time
function applySession(ses){
  if (!ses) return;
  const pr = ses.project || {};
  if (Array.isArray(pr.sections)){ A.S.offset = +pr.offset || 0; A.S.sections = pr.sections; A.S.arr = pr.arr || []; A.S.set = { ...E.DEFAULT_SET, ...pr.set }; E.normAll(); }
  A.sel = ses.sel || ses.selEnt || A.sel;
  A.zoom = E.clamp(+ses.zoom || 1, 1, 1e6);
  invalidate(); UI.render();
  A.playhead = E.clamp(+ses.playhead || 0, 0, tl().total);
  UI.setZoom(A.zoom); UI.updateReadout();
}
async function boot(){
  const ses = session();
  if (SHOW.cur && !(ses && ses.demo)){
    const sg = SHOW.songs[songIdx(SHOW.cur)];
    await UI.busy("Reopening " + (sg ? sg.name : "your show") + "…");
    let ok = false;
    try { const f = await idbGet("song:" + SHOW.cur); if (f && f.data){ await openAudio(f.data, f.name); ok = true; } } catch(e){ ok = false; }
    UI.busy("");
    if (ok){ if (ses && ses.name === A.track.name){ ses.project = JSON.parse(snapshot()); applySession(ses); } else UI.render(); return; }
    const want = sg ? sg.name : "your track";
    openDemo(); SHOW.cur = null; saveShow(); UI.render();
    UI.toast(`Add “${want}” again to carry on. Its click map comes back with it.`);
    return;
  }
  if (ses && !ses.demo){
    // a song from Pit Click 1 before the show list existed: its audio was kept as "lastFile"
    await UI.busy("Reopening " + ses.name + "…");
    let ok = false, f = null;
    try { f = await idbGet("lastFile"); if (f && f.data && f.name.replace(/\.[^.]+$/, "") === ses.name){ const tr = await PL.decode(f.data.slice(0), f.name); ok = Math.abs(tr.dur - ses.dur) < 0.5; if (ok) setSong(tr, { offset: 0, sections: [], arr: [], set: { ...E.DEFAULT_SET } }); } } catch(e){ ok = false; }
    UI.busy("");
    if (ok){
      applySession(ses);
      try { const id = E.uid(); await idbPut("song:" + id, f); SHOW.songs = [{ id, name: A.track.name, dur: A.track.dur, flows: false }]; SHOW.cur = id; saveShow(); UI.render(); } catch(e){}
      return;
    }
    openDemo(); UI.render();
    UI.toast(`Add “${ses.name}” again to carry on. Its click map comes back with it.`);
    return;
  }
  openDemo();
  if (ses && ses.demo) applySession(ses); else UI.render();
}
boot();
