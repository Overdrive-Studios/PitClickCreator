// Setups used to prove the new engine matches Pit Click 1 exactly. Each runs against the demo song.
export const SCENARIOS = {
  "demo as is": "",
  "keep-length + safety x3": "S.set.straight = true; const e = S.arr[3]; e.safety = true; e.open = false; e.vt = 'safety'; e.repeat = 3;",
  "keep-length + vamp till GO": "S.set.straight = true;",
  "no click in A,B": "S.sections[0].mute = true; S.sections[1].mute = true;",
  "repeat x2, count-in 1 bar": "S.arr[1].repeat = 2; S.set.countIn = 1;",
  "B in close over A": "S.sections[1].nudge = (S.sections[1].nudge||0) - 300; computeSrc();",
  "bar 1 later": "S.offset = 5.6; computeSrc();",
  "count-in 3 clicks": "S.set.ciClicks = 3;",
  "Verse in 2": "editMeter(S.sections[1], 'clickOn', 'e2');",
  "wait for GO on Waltz": "S.arr[3].cue = true;",
  "track to FOH": "S.set.qlTrack = 'foh';",
  "track + click mix": "S.set.qlTrack = 'mix';",
  "vamp loops bars 2 of 2": "S.arr[2].loopFrom = 2; S.arr[2].loopTo = 2;",
  "skip the Seven": "S.arr[4].skip = true;",
  "reordered: Tag before Waltz": "const t = S.arr.splice(5, 1)[0]; S.arr.splice(3, 0, t);",
  "intro click + safety set": "S.arr.unshift({id:'intro', kind:'click', bars:2, num:4, den:4, unit:'4', bpm:100, groups:[1,1,1,1], clickOn:'all', label:'+', name:'Intro click'}); normAll(); const e = S.arr[3]; e.vt = 'safety'; e.safety = true; e.open = false; e.repeat = 2;",
};
// What gets compared: everything an export or playback depends on, with random ids left out.
export const REPORT = `(() => {
  const r = build("show", true);
  const f = x => x == null ? null : +(+x).toFixed(6);
  const chunks = r.map(c => [c.kind, f(c.t), f(c.dur), f(c.src), !!c.click, c.bar, c.bars, c.label || "", c.pass || 0, c.passes || 0, !!c.open, !!c.safety, !!c.goStart, c.name || ""]);
  const q = qlabPlan();
  const cues = q.map(c => c.type === "audio" ? [c.type, c.num, c.name, c.file, f(c.dur), JSON.stringify(c.marks), c.last, c.what, c.notes] : [c.type, c.num, c.name, c.target, c.what, c.notes]);
  const script = qlabScript(q, "Demo"), sheet = cueSheet(q, "Demo");
  const ren = renderChunks(r); let h1 = 0, h2 = 0;
  for (let i = 0; i < ren.K.length; i++){ h1 = (h1 * 31 + Math.round(ren.K[i] * 1e6)) | 0; h2 = (h2 * 31 + Math.round((ren.L[i] + ren.R[i]) * 1e6)) | 0; }
  return JSON.stringify({chunks, total: f(r.total), cues, script, sheet, audio: [ren.K.length, h1, h2]});
})()`;
