# Pull the proven, screen-free logic out of the old single-file app into src/engine.js, verbatim.
import re, json
src = open("/home/claude/pitclickcreator/v1/index.html").read()
s0 = src.index("<script>") + 8; s1 = src.rindex("</script>"); js = src[s0:s1].split("\n")
blocks = json.load(open("/home/claude/pitclickcreator/tools/blocks.json"))
byname = {}
for b in blocks:
    if b["name"] and b["name"] not in byname: byname[b["name"]] = b
GROUPS = [
 ("Meters, tempo and time", "clamp uid UNITS USYM UNAME DSYM feels feelStep feelOk feelN feelTxt editMeter isCompound defGroups defUnit parseSig parseGroups setSig normMeter vtOf vtName normAll meterOf steady hasRamp TMC timeMap bpmAt pulse barDur simple barClicks sigTxt tempoTxt fmtT parseTime fmtT2 fmtBpm"),
 ("The project: sections, running order, anchoring", "DEFAULT_SET letterFor relabel snapshot anchored PINS pin startsById reanchor secById nextLabel computeSrc defaultArr"),
 ("Count-in", "ciOn ciTxt ciOf ciChunk"),
 ("The timeline: what plays, in order", "build beatsOf"),
 ("Click sounds and rendering", "clickSamples clickCache renderChunks"),
 ("Tempo detection and waveform peaks", "makeFFT detectTempo onsetEnvelope ONSET_BIAS envAt fitSection applyFit computePeaks"),
 ("Files: WAV, MIDI, zip", "wav24 midiFile vl CRC zip mixCentre runSheet"),
 ("QLab", "ascii fileSafe asq qlFOH qlMix qlHasTrack qlRouting qlSong qlabPlan qlabScript cueSheet qlChans"),
 ("Demo song", "makeDemo"),
]
TOP = re.compile(r'^(async function|function|const |let |var |class |/\*|//|\$\(|document\.|window\.|try|if \(|for \(|\[|"use strict")')
def blk(n):
    b = byname[n]; a = b["i"]; e = a + 1
    while e < len(js) and not TOP.match(js[e]): e += 1   # template strings can hold lines that start at column 0
    lines = js[a:e]
    while lines and not lines[-1].strip(): lines.pop()
    return "\n".join(lines)
out = ['''// Pit Click engine: everything that decides what the click does, with no screen code.
// The code here is carried over unchanged from Pit Click 1 (v48), where it was tested in use, so exports match.
// The interface calls use(project, track) whenever the song changes; every function below works on those.
"use strict";
let S = null, track = null;
export function use(project, trk){ S = project; track = trk; }
export const current = () => ({project: S, track});
let notify = () => {};
export function onNotice(fn){ notify = fn || (() => {}); }
''']
exported = []
for title, names in GROUPS:
    out.append(f"\n/* ---------------- {title} ---------------- */")
    for n in names.split():
        text = blk(n)
        text = re.sub(r'\btoast\(', 'notify(', text)
        m = re.search(r'^((?:\s*//[^\n]*\n)*)(\s*)(async\s+function|function|const|let)\b', text)
        kw = m.group(3)
        if kw == "let" and n not in ("PINS",):
            pass
        text = text[:m.start(3)] + ("export " if kw != "let" else "") + text[m.start(3):]
        if kw != "let": exported.append(n)
        out.append(text)
eng = "\n".join(out) + "\n"
# makeDemo: return the demo instead of writing globals and the screen
eng = eng.replace('''  track = {name:"Demo track", sr, ch:[L, R], len, dur:len / sr, demo:true};
  computePeaks(track);
  S = {offset, sections, set:{...DEFAULT_SET}, arr: sections.map(s => ({id:uid(), kind:"sec", sec:s.id, repeat:s.name === "Vamp" ? 3 : 1, open:s.name === "Vamp", skipStart:0, skipEnd:0}))};
  $("#trkName").textContent = "Demo track (example) · " + fmtT(track.dur);''', '''  const trk = {name:"Demo track", sr, ch:[L, R], len, dur:len / sr, demo:true};
  computePeaks(trk);
  const project = {offset, sections, set:{...DEFAULT_SET}, arr: sections.map(s => ({id:uid(), kind:"sec", sec:s.id, repeat:s.name === "Vamp" ? 3 : 1, open:s.name === "Vamp", skipStart:0, skipEnd:0}))};
  return {track: trk, project};''')
# render: keep the click-sample cache in the engine
eng = eng.replace("const smp = renderShow.cs || (renderShow.cs = {});", "const smp = renderChunks.cs || (renderChunks.cs = {});")
# anchored edits: the part of the old mut() that belongs to the project, not the screen
eng += '''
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
'''
open("/home/claude/pitclickcreator/app/src/engine.js", "w").write(eng)
leftover = sorted(set(re.findall(r'\$\(|\bdocument\.|\bwindow\.|\btoast\(|\bbusy\(|renderShow|\bplayhead\b(?!\s*reaches)', eng)))
print("engine.js:", eng.count("\n"), "lines,", len(exported), "exports; leftover screen refs:", leftover)
