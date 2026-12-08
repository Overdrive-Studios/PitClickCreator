// The screen: header and LCD, the show's song list, the timeline, the inspector and the menus.
import * as E from "./engine.js";
import { A, hooks, tl, invalidate, liveChunks, chunkAt, entById, spans, select, mut, undo, redoIt, snapshot,
  saveLocal, saveNow, setLocked, SHOW, songIdx, curSong, addSongs, switchSong, removeSong, moveSong, toggleFlow, openDemo } from "./app.js";
import * as PL from "./player.js";
import * as O from "./ops.js";
import * as X from "./exporter.js";

export const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
const S = () => A.S;

/* ---------- toast and busy ---------- */
let toastT = 0;
export function toast(m){ const el = $("#toast"); el.textContent = m; el.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("show"), Math.min(9000, 2600 + m.length * 45)); }
export function busy(m){ $("#busy").hidden = !m; $("#busyMsg").textContent = m || ""; return m ? new Promise(r => requestAnimationFrame(() => setTimeout(r, 20))) : Promise.resolve(); }

// a yes/no question inside the page (browser confirm boxes are blocked in some places Pit Click runs)
export function ask(msg, ok){
  return new Promise(res => {
    const d = $("#ask"); $("#askMsg").textContent = msg; $("#askOk").textContent = ok || "OK"; d.hidden = false; $("#askOk").focus();
    const done = v => { d.hidden = true; $("#askOk").onclick = $("#askCancel").onclick = null; document.removeEventListener("keydown", key, true); res(v); };
    const key = e => { if (e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); done(false); } };
    $("#askOk").onclick = () => done(true); $("#askCancel").onclick = () => done(false); document.addEventListener("keydown", key, true);
  });
}

/* ---------- colours ---------- */
const PAL = ["#64D2FF", "#BF5AF2", "#30D158", "#FF9F0A", "#FF6482", "#5E9CFF", "#FFD60A"];
const LIGHT = new Set(["#64D2FF", "#30D158", "#FF9F0A", "#FFD60A"]);
const fgOn = bg => LIGHT.has(bg) ? "#1C1C1E" : "#FFFFFF";
function partCol(e, sec){
  if (e.skip) return "#3A3A3D";
  if (e.kind === "click") return "#FFD60A";
  if (e.open || e.safety) return E.vtOf(e) === "safety" ? "#1A6FE6" : "#FF453A";
  if (e.repeat > 1) return "#30D158";
  const i = sec ? S().sections.indexOf(sec) : 0;
  const p = PAL.filter(c => c !== "#30D158" && c !== "#FFD60A");
  return p[i % p.length];
}

/* ---------- note glyphs (score style) ---------- */
const NOTE = { "16": { f: 1, fl: 2 }, "8": { f: 1, fl: 1 }, "8.": { f: 1, fl: 1, d: 1 }, "4": { f: 1, fl: 0 }, "4.": { f: 1, fl: 0, d: 1 }, "2": { f: 0, fl: 0 }, "2.": { f: 0, fl: 0, d: 1 } };
const FLAG = "M9.1 2.2 C 9.6 5.4, 14.2 6.6, 12.4 11.4";
function noteSVG(u, h = 16){
  const n = NOTE[u] || NOTE["4"];
  let fl = ""; for (let i = 0; i < n.fl; i++) fl += `<path d="${FLAG}" transform="translate(0 ${i * 4})" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`;
  return `<svg width="${h * 16 / 22}" height="${h}" viewBox="0 0 16 22" aria-hidden="true" style="flex:none"><ellipse cx="5.6" cy="17.6" rx="3.9" ry="2.75" transform="rotate(-22 5.6 17.6)" ${n.f ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.5"'}/><rect x="8.35" y="2" width="1.3" height="15.2" fill="currentColor"/>${fl}${n.d ? '<circle cx="13.6" cy="18" r="1.45" fill="currentColor"/>' : ""}</svg>`;
}
const tempoTxt = (o, live) => `${E.USYM[o.unit] || "♩"} = ${live != null ? Math.round(live) : E.fmtBpm(o.bpm)}${E.hasRamp(o) && live == null ? " → " + E.fmtBpm(o.rampTo) : ""}`;

/* ---------- workflow steps ---------- */
const STEPS = [["lineup", "Line up bar 1"], ["tempo", "Check the tempo"], ["vamps", "Mark vamps and safeties"], ["export", "Export"]];
function steps(){ const s = S().set; if (!s.steps) s.steps = S().sections.length > 1 ? { lineup: 1, tempo: 1 } : {}; return s.steps; }
export function stepDone(k){ if (!S()) return; const st = steps(); if (st[k]) return; st[k] = 1; saveLocal(); renderSteps(); }
function renderSteps(){
  const st = steps(); let now = STEPS.findIndex(([k]) => !st[k]);
  $("#steps").innerHTML = STEPS.map(([k, l], i) => `<li><button data-step="${k}" class="${st[k] ? "done" : i === now ? "now" : ""}">${st[k] ? "✓" : i === now ? "●" : "○"} ${l}</button></li>`).join("") +
    `<li class="hint">${now < 0 ? "Ready for the show." : STEP_HINT[STEPS[now][0]]}</li>`;
}
const STEP_HINT = {
  lineup: "Drag the first green start line onto the first hit, or press Line up.",
  tempo: "Play it and listen. Split at each change of tempo or time signature (S).",
  vamps: "Click a part, then pick how it plays on the right.",
  export: "Make the cues for QLab or CueRunner.",
};
async function stepClick(k){
  if (k === "lineup"){
    const s = S().sections[0]; if (!s) return;
    const e = S().arr.find(x => x.kind === "sec" && x.sec === s.id); if (e) select(e.id);
    A.playhead = 0; $("#tl").scrollLeft = 0;
    await O.lineUp(s); stepDone("lineup");
  } else if (k === "tempo"){
    const e = (S().arr.find(x => x.id === A.sel && x.kind === "sec")) || S().arr.find(x => x.kind === "sec"); if (e) select(e.id);
    const f = $('#insp [data-f="bpm"]'); if (f){ f.focus(); f.select(); }
    toast("Check the tempo of each part on the right. Tap along with T while it plays if you're not sure."); stepDone("tempo");
  } else if (k === "vamps"){
    toast("Click a part, then set Plays on the right: Repeat, Vamp (loops until the MD's GO) or Safety (a set number of times, or until GO)."); stepDone("vamps");
  } else openPop("exportPop", $("#exportBtn"));
}

/* ---------- header ---------- */
function renderHeader(){
  const sg = curSong(), i = sg ? songIdx(sg.id) : -1;
  $("#songTitle").textContent = A.track ? (A.track.demo ? "Demo song" : A.track.name) : "Pit Click";
  $("#songSub").textContent = A.track ? (i >= 0 ? `Song ${i + 1} of ${SHOW.songs.length} · ${E.fmtT(A.track.dur)}` : A.track.demo ? "Add your own tracks with +" : E.fmtT(A.track.dur)) : "";
  const s = S().set;
  $("#ciBtn").textContent = "Count-in: " + (E.ciOn() ? ((s.ciClicks | 0) > 0 ? `${s.ciClicks} click${s.ciClicks > 1 ? "s" : ""}` : `${s.countIn} bar${s.countIn > 1 ? "s" : ""}`) : "none");
  $("#clickBtn").textContent = "Click: " + ({ beep: "beep", wood: "woodblock", low: "low" })[s.sound] + (s.sub > 1 ? ` in ${s.sub}s` : "");
  document.body.classList.toggle("locked", A.locked);
  $("#lockBtn").textContent = A.locked ? "Unlock the show" : "Lock the show";
  const chk = (el, on, txt) => { el.innerHTML = `<span><span class="ck">${on ? "✓" : ""}</span>${txt}</span>`; };
  chk($("#keepLenBtn"), !!s.straight, "Keep the song's length");
  chk($("#anchorBtn"), s.anchor !== false, "Edits keep other sections in place");
  chk($("#lettersBtn"), s.autoLabel !== false, "Letter sections A, B, C… automatically");
  $("#undoBtn").disabled = !A.hist.length; $("#redoBtn").disabled = !A.redo.length;
}
export function updateReadout(lp){
  if (!S()) return;
  const c = lp && lp.ch ? lp.ch : chunkAt(A.playhead);
  let within = lp ? lp.within : (c ? A.playhead - c.t : 0);
  if (c && !lp && c.open) within = within % c.dur;
  let bar = "–", beatTxt = "", part = "–", tempo = "–", status = "", col = "";
  if (c){
    if (c.tm && (c.kind === "sec" || c.kind === "click" || c.kind === "lead")){
      const tm = c.tm, b0 = c.barOff || 0, base = tm.barT[b0], from = c.clickFrom || 0, w = Math.max(0, within - from);
      let b = b0; while (b < tm.bars - 1 && tm.barT[b + 1] - base <= w + 1e-6) b++;
      const inBar = w - (tm.barT[b] - base);
      let beat = 1, q = b * tm.n; for (const [t, , n, , qq] of tm.clicks[b]) if (t <= inBar + 1e-6){ beat = n; q = qq; }
      const bi = b - b0;
      if (c.kind === "lead"){ bar = within < from ? "–" : "c" + (bi + 1); beatTxt = "." + beat; }
      else { bar = String(c.bar + Math.min(bi, c.bars - 1)); beatTxt = "." + beat; }
      tempo = (tm.ramp ? tempoTxt(c, E.bpmAt(c, tm, q)) : tempoTxt(c)) + " · " + E.sigTxt(c);
    }
    if (c.kind === "sec" || c.kind === "click"){
      const e = S().arr[c.ent], sec = e && E.secById(e.sec); col = e ? partCol(e, sec) : "";
      const pass = c.open ? (lp ? ` · time ${lp.pass + 1}` : " · till GO") : (c.passes > 1 ? ` · ${c.pass + 1} of ${c.passes}` : "");
      part = `${c.label ? c.label + " " : ""}${c.name || ""}${pass}`;
    } else { part = c.kind === "lead" ? "Count-in" : c.name || (c.kind === "tail" ? "Tail" : c.kind === "pre" ? "Before bar 1" : "–"); if (c.kind === "gap") bar = "hold"; }
    const P = PL.P;
    if (P && P.waiting) status = `Stopped. GO starts ${P.waiting.label ? P.waiting.label + " " : ""}${P.waiting.name || ""} with a count-in`;
    else if (lp && c.open) status = P && P.go ? "GO: leaving after this time through" : (c.vt === "safety" ? "Safety" : "Vamp") + ": waiting for GO";
    else if (lp && c.safety) status = c.pass === c.passes - 1 ? "Last time through" : P && P.go ? "GO: moving on after this time" : "GO moves on early";
    else if (P && P.go) status = "GO armed for the next vamp";
  }
  $("#lcdBar").innerHTML = esc(bar) + (beatTxt ? `<i>${beatTxt}</i>` : "");
  const pe = $("#lcdPart"); pe.textContent = part; pe.style.color = col && col !== "#3A3A3D" ? (col === "#1A6FE6" ? "#64A8FF" : col) : "";
  $("#lcdTempo").textContent = tempo; $("#lcdTime").textContent = E.fmtT(A.playhead); $("#lcdStatus").textContent = status;
  const P = PL.P, g = $("#goBtn");
  g.classList.toggle("wait", !!(P && P.waiting) || !!(lp && c && (c.open || (c.safety && c.pass < c.passes - 1)) && !(P && P.go)));
  g.classList.toggle("armed", !!(P && P.go));
  $("#ph").style.left = (A.playhead * pps) + "px";
  markNow(lp && lp.ch ? lp.ch.ent : null);
}
let lastNow;
function markNow(ei){
  if (ei === lastNow) return; lastNow = ei;
  document.querySelectorAll(".pb.now").forEach(e => e.classList.remove("now"));
  if (ei != null){ const el = document.querySelector(`.pb[data-i="${ei}"]`); if (el) el.classList.add("now"); }
}

/* ---------- songs ---------- */
function renderSongs(){
  const list = $("#songs");
  if (!SHOW.songs.length){ list.innerHTML = ""; $("#navNote").textContent = "Add the show's backing tracks with +, or drop them anywhere. Each song keeps its own click map."; return; }
  $("#navNote").textContent = SHOW.songs.length > 1 ? "Drag to reorder. ↘ joins a song straight into the next with no GO." : "";
  list.innerHTML = SHOW.songs.map((s, i) => `<li draggable="${!A.locked}" data-id="${s.id}" class="${s.id === SHOW.cur ? "cur" : ""}" title="${esc(s.name)}">
    <span class="tab" style="background:${PAL[i % PAL.length]}"></span><span class="n num">${i + 1}</span><span class="nm">${esc(s.name)}</span>
    ${i < SHOW.songs.length - 1 ? `<button class="flow${s.flows ? " on" : ""}" data-a="flow" aria-pressed="${!!s.flows}" title="${s.flows ? "Flows straight into the next song" : "Join straight into the next song"}">↘</button>` : ""}
    <button class="x" data-a="rm" aria-label="Remove ${esc(s.name)} from the show" title="Remove from the show">×</button></li>`).join("");
}
function wireSongs(){
  const list = $("#songs"); let from = -1;
  list.addEventListener("click", e => {
    const li = e.target.closest("li"); if (!li) return; const id = li.dataset.id, a = e.target.closest("[data-a]");
    if (a && a.dataset.a === "flow") return toggleFlow(id);
    if (a && a.dataset.a === "rm"){ const sg = SHOW.songs[songIdx(id)]; if (sg) ask(`Remove “${sg.name}” from the show? Its click map stays on this computer.`, "Remove").then(y => { if (y) removeSong(id); }); return; }
    switchSong(id);
  });
  list.addEventListener("dragstart", e => { const li = e.target.closest("li"); if (!li) return; from = songIdx(li.dataset.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", li.dataset.id); });
  list.addEventListener("dragover", e => {
    if (from < 0) return; e.preventDefault();
    list.querySelectorAll("li").forEach(l => l.classList.remove("drop-before", "drop-after"));
    const li = e.target.closest("li"); if (!li) return; const r = li.getBoundingClientRect();
    li.classList.add(e.clientY < r.top + r.height / 2 ? "drop-before" : "drop-after");
  });
  list.addEventListener("drop", e => {
    if (from < 0) return; e.preventDefault(); e.stopPropagation();
    const li = e.target.closest("li"); list.querySelectorAll("li").forEach(l => l.classList.remove("drop-before", "drop-after"));
    if (li){ const r = li.getBoundingClientRect(); let to = songIdx(li.dataset.id) + (e.clientY < r.top + r.height / 2 ? 0 : 1); if (to > from) to--; moveSong(from, to); }
    from = -1;
  });
  list.addEventListener("dragend", () => { from = -1; list.querySelectorAll("li").forEach(l => l.classList.remove("drop-before", "drop-after")); });
}

/* ---------- timeline ---------- */
const RULER = 22, PARTS_B = 94, WAVE_T = 94, TEMPO_H = 56;
let H = 352, WAVE_B = 294, TEMPO_T = 294;
let pps = 1;
const ZMAX = () => Math.max(2, 4000 * Math.max(1, tl().total) / Math.max(200, $("#tl").clientWidth));
function zoomFromSlider(v){ return Math.exp(Math.log(ZMAX()) * v / 1000); }
function sliderFromZoom(z){ return Math.round(1000 * Math.log(Math.max(1, z)) / Math.log(ZMAX())); }
export function setZoom(z, anchorX){
  const lane = $("#tl"); z = E.clamp(z, 1, ZMAX());
  const ax = anchorX == null ? lane.clientWidth / 2 : anchorX, t = (lane.scrollLeft + ax) / pps;
  A.zoom = z; drawLane(); lane.scrollLeft = Math.max(0, t * pps - ax); drawLane();
  $("#zoom").value = sliderFromZoom(z); saveLocal();
}
function follow(){
  const lane = $("#tl"), x = A.playhead * pps;
  if (x < lane.scrollLeft + 20 || x > lane.scrollLeft + lane.clientWidth - 60) lane.scrollLeft = Math.max(0, x - lane.clientWidth * 0.25);
}
function drawNote(g, u, x, y, h){
  const n = NOTE[u] || NOTE["4"], k = h / 22;
  g.save(); g.strokeStyle = g.fillStyle; g.translate(x, y - h); g.scale(k, k);
  g.beginPath(); g.ellipse(5.6, 17.6, 3.9, 2.75, -22 * Math.PI / 180, 0, Math.PI * 2);
  if (n.f) g.fill(); else { g.lineWidth = 1.5; g.stroke(); }
  g.fillRect(8.35, 2, 1.3, 15.2); g.lineWidth = 1.6; g.lineCap = "round";
  for (let i = 0; i < n.fl; i++){ g.save(); g.translate(0, i * 4); g.stroke(new Path2D(FLAG)); g.restore(); }
  if (n.d){ g.beginPath(); g.arc(13.6, 18, 1.45, 0, Math.PI * 2); g.fill(); }
  g.restore(); return 16 * k;
}
let hatch = null;
export function drawLane(){
  if (!S()) return;
  const r = tl(), lane = $("#tl"), cv = $("#cv"), track = A.track;
  const vw = Math.max(200, lane.clientWidth), total = Math.max(r.total, 1), W = Math.round(vw * A.zoom);
  H = E.clamp(lane.clientHeight, 300, 560); WAVE_B = H - TEMPO_H; TEMPO_T = WAVE_B;
  $("#tlInner").style.height = H + "px";
  pps = W / total;
  $("#tlInner").style.width = W + "px";
  const sl = E.clamp(lane.scrollLeft, 0, Math.max(0, W - vw)), X1 = sl + vw;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (cv.width !== Math.floor(vw * dpr) || cv.height !== Math.floor(H * dpr)){ cv.width = Math.floor(vw * dpr); cv.height = Math.floor(H * dpr); cv.style.width = vw + "px"; cv.style.height = H + "px"; }
  cv.style.left = sl + "px";
  const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, -sl * dpr, 0); g.clearRect(sl, 0, vw, H);
  const vis = c => (c.t + c.dur) * pps >= sl - 2 && c.t * pps <= X1 + 2;
  // ruler and lane backgrounds
  g.fillStyle = "#2A2A2D"; g.fillRect(sl, 0, vw, RULER);
  g.fillStyle = "#161618"; g.fillRect(sl, WAVE_T, vw, WAVE_B - WAVE_T);
  g.fillStyle = "#202022"; g.fillRect(sl, TEMPO_T, vw, H - TEMPO_T);
  g.fillStyle = "#111"; g.fillRect(sl, RULER - 1, vw, 1); g.fillRect(sl, TEMPO_T, vw, 1);
  // selected part: a light wash behind its audio
  const si = S().arr.findIndex(e => e.id === A.sel);
  for (const c of r){ if (c.ent === si && c.kind !== "gap" && vis(c)){ g.fillStyle = "rgba(255,255,255,.045)"; g.fillRect(c.t * pps, WAVE_T, c.dur * pps, WAVE_B - WAVE_T); } }
  // holds and lead-ins: hatched
  if (!hatch){ const p = document.createElement("canvas"); p.width = p.height = 12; const q = p.getContext("2d"); q.strokeStyle = "rgba(255,255,255,.07)"; q.lineWidth = 4; q.beginPath(); q.moveTo(-3, 15); q.lineTo(15, -3); q.stroke(); hatch = g.createPattern(p, "repeat"); }
  for (const c of r){ if (c.kind === "gap" && vis(c)){ g.fillStyle = hatch; g.fillRect(c.t * pps, WAVE_T, c.dur * pps, WAVE_B - WAVE_T); } }
  // waveform
  const top = WAVE_T + 16, bot = WAVE_B - 6, mid = (top + bot) / 2, half = (bot - top) / 2;
  if (track && track.peaks){
    const pk = track.peaks, R = pk.rate, raw = pps > R / 2, sr = track.sr, c0 = track.ch[0], c1 = track.ch[1] || c0, gain = pk.gain || 1;
    let ci = 0;
    for (let x = Math.floor(sl); x < X1; x++){
      const t = x / pps;
      while (ci < r.length - 1 && t >= r[ci].t + r[ci].dur) ci++;
      const c = r[ci]; if (!c || c.src == null) continue;
      const st = c.src + (t - c.t); if (st < 0 || st >= track.dur) continue;
      let mx = 0, mn = 0;
      if (raw){ const i0 = Math.floor(st * sr), i1 = Math.max(i0 + 1, Math.min(track.len, Math.floor((st + 1 / pps) * sr))); for (let i = i0; i < i1; i++){ const v = (c0[i] + c1[i]) * 0.5 * gain; if (v > mx) mx = v; if (v < mn) mn = v; } }
      else { const i0 = Math.floor(st * R), i1 = Math.max(i0 + 1, Math.floor((st + 1 / pps) * R)); for (let i = i0; i < i1 && i < pk.max.length; i++){ if (pk.max[i] > mx) mx = pk.max[i]; if (pk.min[i] < mn) mn = pk.min[i]; } }
      g.fillStyle = c.kind === "gap" || c.kind === "pre" || c.kind === "tail" ? "#5A5A5E" : "#8E8E93";
      const y0 = mid - mx * half, y1 = mid - mn * half; g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
    }
  }
  // click grid and bar numbers
  g.font = "500 10px " + getComputedStyle(document.body).fontFamily; g.textBaseline = "middle";
  let lastLbl = -1e9;
  for (const c of r){
    if (!c.tm || !(c.kind === "sec" || c.kind === "click" || c.kind === "lead") || !vis(c)) continue;
    const tm = c.tm, b0 = c.barOff || 0, base = tm.barT[b0], from = c.clickFrom || 0;
    for (let b = b0; b < tm.bars; b++){
      const tb = c.t + from + tm.barT[b] - base; if (tb >= c.t + c.dur - 1e-6) break;
      if (tb * pps > X1 + 2) break;
      if ((c.t + from + tm.barT[b + 1] - base) * pps < sl - 30) continue;
      const x = Math.round(tb * pps);
      if (c.click){
        g.fillStyle = "rgba(255,255,255,.5)"; g.fillRect(x - 1, WAVE_T, 2, WAVE_B - WAVE_T);
        const bc = tm.clicks[b].filter(z => z[1] !== "sub"), bw = ((tm.barT[b + 1] - tm.barT[b]) / bc.length) * pps;
        if (bw > 5){ g.fillStyle = "rgba(255,255,255,.14)"; for (let k = 1; k < bc.length; k++){ const xb = (tb + bc[k][0]) * pps; if (xb < (c.t + c.dur) * pps) g.fillRect(Math.round(xb), WAVE_T, 1, WAVE_B - WAVE_T); } }
      } else { g.fillStyle = "rgba(255,255,255,.16)"; g.fillRect(x, WAVE_T, 1, WAVE_B - WAVE_T); }
      g.fillStyle = "#48484C"; g.fillRect(x, 0, 1, RULER - 1);
      const n = c.kind === "lead" ? "c" + (b - b0 + 1) : String(c.bar + b - b0);
      if (x - lastLbl > (c.kind === "lead" ? 18 : 26)){ g.fillStyle = c.kind === "lead" ? "#8E8E93" : "#A1A1A6"; g.fillText(n, x + 3, RULER / 2); lastLbl = x; }
    }
  }
  // section start lines (drag these onto the hits) and Wait-for-GO marks
  g.font = "600 11px " + getComputedStyle(document.body).fontFamily;
  for (const c of r){
    if (!vis(c)) continue;
    if (c.kind === "gap"){ const w = c.dur * pps; if (w > 60){ g.fillStyle = "#A1A1A6"; g.fillText(w > 110 ? "Hold · no click" : "Hold", c.t * pps + 6, WAVE_T + 10); } continue; }
    if (c.kind !== "sec" || c.pass > 0 || c.barOff > 0 || c.part === "out" || c.src == null) continue;
    const x = Math.round(c.t * pps), e = S().arr[c.ent];
    g.fillStyle = "#30D158"; g.fillRect(x - 1, WAVE_T, 2, WAVE_B - WAVE_T); g.fillRect(x - 4, WAVE_T, 8, 4);
    if (c.goStart){ g.fillStyle = "#FFB340"; g.fillRect(x - 4, WAVE_T, 3, WAVE_B - WAVE_T); g.fillText("GO", x + 5, WAVE_B - 10); }
    if (e && e.skip) continue;
  }
  for (const c of r){ if (c.kind === "click" && c.goStart && vis(c)){ const x = Math.round(c.t * pps); g.fillStyle = "#FFB340"; g.fillRect(x - 4, WAVE_T, 3, WAVE_B - WAVE_T); g.fillText("GO", x + 5, WAVE_B - 10); } }
  // tempo lane
  const pts = []; let lo = Infinity, hi = -Infinity;
  for (const c of r){
    if (!c.tm || !(c.kind === "sec" || c.kind === "click" || c.kind === "lead")) { pts.push(null); continue; }
    const tm = c.tm, b0 = c.barOff || 0, base = tm.barT[b0], from = c.clickFrom || 0, seg = [];
    if (!tm.ramp){ const v = c.bpm * (E.UNITS[c.unit] || 1); seg.push([c.t, c.bpm], [c.t + c.dur, c.bpm]); }
    else for (let b = b0; b <= tm.bars; b++){ const tb = c.t + from + tm.barT[Math.min(b, tm.bars)] - base; if (tb > c.t + c.dur + 1e-6) break; seg.push([tb, E.bpmAt(c, tm, Math.min(b * tm.n, tm.n * tm.bars - 1))]); }
    for (const [, v] of seg){ lo = Math.min(lo, v); hi = Math.max(hi, v); }
    pts.push(seg);
  }
  if (lo < Infinity){
    if (hi - lo < 10){ const m = (hi + lo) / 2; lo = m - 5; hi = m + 5; }
    const y = v => H - 10 - (v - lo) / (hi - lo) * (H - TEMPO_T - 24);
    g.strokeStyle = "#FFB340"; g.lineWidth = 2; g.fillStyle = "#FFB340";
    let prevEnd = null;
    for (const seg of pts){
      if (!seg){ prevEnd = null; continue; }
      g.beginPath(); seg.forEach(([t, v], k) => { const X = t * pps, Y = y(v); if (k === 0){ if (prevEnd) { g.moveTo(prevEnd[0], prevEnd[1]); g.lineTo(X, Y); } else g.moveTo(X, Y); } else g.lineTo(X, Y); }); g.stroke();
      const l = seg[seg.length - 1]; prevEnd = [l[0] * pps, y(l[1])];
    }
    // tempo labels where the tempo changes
    let lastV = null, lastX = -1e9;
    for (const c of r){
      if (!c.tm || !(c.kind === "sec" || c.kind === "click") || !vis(c)) continue;
      const k = c.bpm + "|" + c.unit + "|" + (c.rampTo || 0);
      if (k === lastV) continue; lastV = k;
      const x = c.t * pps + 6; if (x - lastX < 70) continue; lastX = x;
      g.fillStyle = "#FFB340"; const w = drawNote(g, c.unit, x, TEMPO_T + 18, 13);
      g.fillText("= " + E.fmtBpm(c.bpm) + (E.hasRamp(c) ? (c.rampTo < c.bpm ? "  rit. to " : "  accel. to ") + E.fmtBpm(c.rampTo) : ""), x + w + 2, TEMPO_T + 12);
    }
  }
  if (blockDrag && blockDrag.moved && blockDrag.drop){ const d = $("#drop"); d.hidden = false; d.style.left = (blockDrag.drop.x * pps) + "px"; } else $("#drop").hidden = true;
  $("#ph").style.left = (A.playhead * pps) + "px";
  renderParts();
}
// the parts lane: one block per part of the song, as it plays
let partsKey = "";
function renderParts(){
  const r = tl(), sp = {};
  for (const c of r){
    if (c.kind === "lead" || c.kind === "pre" || c.kind === "tail" || c.kind === "gap"){ continue; }
    if (c.ent == null) continue;
    const o = sp[c.ent] || (sp[c.ent] = { t: c.t, end: c.t + c.dur, a: c.bar, b: c.bar + c.bars - 1 }); o.end = Math.max(o.end, c.t + c.dur); o.b = Math.max(o.b, c.bar + c.bars - 1);
  }
  const items = [];
  for (const c of r){
    if (c.kind === "lead") items.push({ cls: " quiet", t: c.t, end: c.t + c.dur, bg: "#2E2E31", fg: "#A1A1A6", name: "Count-in", sub: c.ciTxt || "" });
    else if (c.kind === "gap") items.push({ cls: " quiet", t: c.t, end: c.t + c.dur, bg: "#2E2E31", fg: "#A1A1A6", name: "Hold", sub: "no click" });
  }
  S().arr.forEach((e, i) => {
    const o = sp[i]; if (!o) return;
    const sec = e.kind === "sec" ? E.secById(e.sec) : null, bg = partCol(e, sec), fg = e.skip ? "#A1A1A6" : fgOn(bg);
    const label = e.kind === "click" ? (e.label || "+") : sec ? sec.label : "";
    const name = e.kind === "click" ? (e.name || "Click bars") : sec ? (sec.name || "Section " + sec.label) : "";
    let sub = o.a === o.b ? `bar ${o.a}` : `bars ${o.a}–${o.b}`;
    if (e.open) sub = (E.vtOf(e) === "safety" ? "Safety" : "Vamp") + " till GO · " + sub;
    else if (e.safety) sub = (E.vtOf(e) === "vamp" ? "Vamp" : "Safety") + ` ×${e.repeat} · ` + sub;
    else if (e.repeat > 1) sub = `×${e.repeat} · ` + sub;
    if (e.cue && i > 0) sub = "GO · " + sub;
    items.push({ i, cls: (e.id === A.sel ? " sel" : "") + (A.multi.has(e.id) ? " pick" : "") + (e.skip ? " skip" : ""), t: o.t, end: o.end, bg, fg, mark: label, dash: e.kind === "click", name, sub });
  });
  // skipped parts take no time; show them as a thin sliver where they would have been
  const key = JSON.stringify(items.map(x => [x.i, x.cls, x.t, x.end, x.bg, x.name, x.sub, x.mark])) + pps;
  if (key === partsKey) return; partsKey = key;
  $("#parts").innerHTML = items.map(x => {
    const L = x.t * pps, Wd = Math.max(3, (x.end - x.t) * pps);
    return `<div class="pb${x.cls}${Wd < 44 ? " narrow" : ""}"${x.i != null ? ` data-i="${x.i}"` : ""} style="left:${L}px;width:${Wd}px"><div style="background:${x.bg};color:${x.fg}" title="${esc((x.mark ? x.mark + " " : "") + x.name + (x.sub ? " · " + x.sub : ""))}">${x.mark ? `<span class="mk${x.dash ? " dash" : ""}">${esc(x.mark)}</span>` : ""}<div class="nm" style="display:inline">${esc(x.name)}</div><div class="sb">${esc(x.sub)}</div></div></div>`;
  }).join("");
  lastNow = undefined;
}

/* ---------- timeline mouse ---------- */
let drag = null, secDrag = null, blockDrag = null;
const laneT = e => E.clamp((e.clientX - $("#tlInner").getBoundingClientRect().left) / pps, 0, tl().total);
const laneY = e => e.clientY - $("#tlInner").getBoundingClientRect().top;
function secEdgeAt(e){
  if (A.locked) return null;
  const y = laneY(e); if (y < WAVE_T || y > WAVE_B) return null;
  const x = laneT(e) * pps;
  for (const c of tl()){
    if (c.kind !== "sec" || !c.sid || Math.abs(c.t * pps - x) >= 7) continue;
    if (c.src != null && !(c.pass > 0) && c.part !== "out" && !(c.barOff > 0)) return c.sid;
  }
  return null;
}
function entSlotAt(t){
  const span = {}; for (const c of tl()) if (c.ent != null && c.kind !== "gap"){ const o = span[c.ent] || (span[c.ent] = { a: c.t, b: c.t + c.dur }); o.b = c.t + c.dur; }
  const ks = Object.keys(span).map(Number).sort((x, y) => x - y);
  for (const k of ks){ const o = span[k]; if (t < (o.a + o.b) / 2) return { slot: k, x: o.a }; }
  const last = ks[ks.length - 1]; return last == null ? null : { slot: S().arr.length, x: span[last].b };
}
function pickIds(){ return S().arr.filter(x => x.id === A.sel || A.multi.has(x.id)).map(x => x.id); }
function pickPart(e, id){
  const ids = S().arr.map(x => x.id), cur = A.sel, set = A.multi;
  if (e.shiftKey && cur && cur !== id){ const a = ids.indexOf(cur), b = ids.indexOf(id); set.clear(); for (let k = Math.min(a, b); k <= Math.max(a, b); k++) if (ids[k] !== id) set.add(ids[k]); A.sel = id; }
  else if (e.metaKey || e.ctrlKey){ if (id === cur){ const nx = [...set][0]; if (nx){ set.delete(nx); A.sel = nx; } } else if (set.has(id)) set.delete(id); else { if (cur) set.add(cur); A.sel = id; } }
  else { set.clear(); A.sel = id; }
  set.delete(A.sel); render();
}
function startDrag(e){
  if (e.button > 0) return;
  const inner = $("#tlInner"), y = laneY(e);
  if (e.target.closest(".pb")){
    const pb = e.target.closest(".pb"); if (pb.dataset.i == null) { scrubStart(e); return; }
    e.preventDefault();
    const en = S().arr[+pb.dataset.i]; if (!en) return;
    if (e.shiftKey || e.metaKey || e.ctrlKey){ pickPart(e, en.id); return; }
    if (!(en.id === A.sel || A.multi.has(en.id))){ A.multi.clear(); A.sel = en.id; render(); }
    if (A.locked) return;
    blockDrag = { pid: e.pointerId, id: en.id, x0: e.clientX, t0: laneT(e), moved: false, slide: e.altKey };
    inner.setPointerCapture(e.pointerId); return;
  }
  const sid = secEdgeAt(e);
  if (sid){
    e.preventDefault(); PL.stopIfPlaying(); A.hist.push(snapshot()); if (A.hist.length > 100) A.hist.shift(); A.redo.length = 0;
    E.computeSrc();
    secDrag = { sid, id: e.pointerId, old: E.startsById(), t0: laneT(e), s0: E.secById(sid).start };
    const en = S().arr.find(x => x.kind === "sec" && x.sec === sid && !x.skip); if (en) A.sel = en.id;
    inner.setPointerCapture(e.pointerId); inner.classList.add("dragging"); render(); return;
  }
  if (y >= RULER && y < PARTS_B) return;
  scrubStart(e);
}
function scrubStart(e){
  e.preventDefault();
  drag = { was: PL.playing(), id: e.pointerId };
  PL.stopIfPlaying();
  $("#tlInner").setPointerCapture(e.pointerId); $("#tlInner").classList.add("dragging");
  A.playhead = laneT(e); updateReadout();
}
function moveBlock(e){
  const b = blockDrag, t = laneT(e);
  if (!b.moved){
    if (Math.abs(e.clientX - b.x0) < 5) return; b.moved = true; PL.stopIfPlaying(); $("#tlInner").classList.add("dragging");
    if (b.slide){ A.hist.push(snapshot()); if (A.hist.length > 100) A.hist.shift(); A.redo.length = 0; E.computeSrc(); b.old = E.startsById(); const want = new Set(S().arr.filter(x => x.kind === "sec" && pickIds().includes(x.id)).map(x => x.sec)); b.ids = S().sections.filter(x => want.has(x.id)).map(x => x.id); }
  }
  if (b.slide){
    // Option-drag: slide the picked sections along the recording; the others stay where they are
    let dt = t - b.t0, lo = -Infinity, hi = Infinity; const ids = new Set(b.ids);
    S().sections.forEach((x, i) => {
      if (!ids.has(x.id)) return;
      lo = Math.max(lo, -b.old[x.id]);
      const pv = S().sections[i - 1], nx = S().sections[i + 1];
      if (pv && !ids.has(pv.id)) lo = Math.max(lo, b.old[pv.id] + 0.05 - b.old[x.id]);
      if (nx && !ids.has(nx.id)) hi = Math.min(hi, b.old[nx.id] - 0.05 - b.old[x.id]);
    });
    dt = E.clamp(dt, lo, hi);
    const pins = {}; b.ids.forEach(id => pins[id] = b.old[id] + dt);
    E.reanchor(b.old, pins);
    $("#lcdStatus").textContent = `${dt >= 0 ? "+" : "−"}${Math.abs(dt).toFixed(3)} s in the recording`;
  } else { b.drop = entSlotAt(t); $("#lcdStatus").textContent = b.drop ? "Drop to move the part here" : ""; }
  invalidate(); if (!b.raf) b.raf = requestAnimationFrame(() => { if (blockDrag) blockDrag.raf = 0; drawLane(); });
  edgeScroll(e);
}
function edgeScroll(e){ const lane = $("#tl"), r = lane.getBoundingClientRect(); if (e.clientX > r.right - 30) lane.scrollLeft += 16; else if (e.clientX < r.left + 30) lane.scrollLeft -= 16; }
function wireTimeline(){
  const inner = $("#tlInner");
  inner.addEventListener("pointerdown", startDrag);
  inner.addEventListener("pointermove", e => {
    if (blockDrag && e.pointerId === blockDrag.pid){ moveBlock(e); return; }
    if (secDrag && e.pointerId === secDrag.id){
      const s = E.secById(secDrag.sid); if (!s) return;
      E.computeSrc(); const i = S().sections.indexOf(s), prev = S().sections[i - 1], next = S().sections[i + 1];
      // the line moves by how far you drag; the recording slides under it
      let t = Math.max(prev ? prev.start + 0.05 : 0, secDrag.s0 + (laneT(e) - secDrag.t0));
      if (E.anchored() && next) t = Math.min(t, next.start - 0.05);
      if (i === 0) S().offset = +t.toFixed(4); else s.nudge = (s.nudge || 0) + (t - s.start) * 1000;
      if (E.anchored()) E.reanchor(secDrag.old, { [s.id]: t });
      invalidate(); if (!secDrag.raf) secDrag.raf = requestAnimationFrame(() => { if (secDrag) secDrag.raf = 0; drawLane(); });
      $("#lcdStatus").textContent = `${s.label} starts at ${E.fmtT2(t)} in the recording`;
      return;
    }
    if (!drag){ inner.style.cursor = secEdgeAt(e) ? "col-resize" : ""; return; }
    if (e.pointerId !== drag.id) return;
    A.playhead = laneT(e); updateReadout(); edgeScroll(e);
  });
  const end = e => {
    if (blockDrag && e.pointerId === blockDrag.pid){
      const b = blockDrag; blockDrag = null; inner.classList.remove("dragging"); $("#lcdStatus").textContent = "";
      if (!b.moved) return drawLane();
      if (b.slide){ E.relabel(); saveLocal(); stepDone("lineup"); render(); return; }
      if (b.drop) O.moveEnts(pickIds(), b.drop.slot);
      render(); return;
    }
    if (secDrag && e.pointerId === secDrag.id){
      const first = S().sections[0] && S().sections[0].id === secDrag.sid;
      secDrag = null; inner.classList.remove("dragging"); $("#lcdStatus").textContent = "";
      E.relabel(); saveLocal(); if (first) stepDone("lineup"); render(); return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    const was = drag.was; drag = null; inner.classList.remove("dragging");
    if (was) PL.play(); else saveLocal();
  };
  inner.addEventListener("pointerup", end); inner.addEventListener("pointercancel", end);
  $("#tl").addEventListener("scroll", () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; drawLane(); }); });
  // pinch or Ctrl/Cmd + wheel zooms around the pointer
  let zq = 1, zx = 0, zr = 0;
  $("#tl").addEventListener("wheel", e => {
    if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault();
    zq *= Math.exp(-e.deltaY * 0.01); zx = e.clientX - $("#tl").getBoundingClientRect().left;
    if (!zr) zr = requestAnimationFrame(() => { zr = 0; const f = zq; zq = 1; setZoom(A.zoom * f, zx); });
  }, { passive: false });
  $("#zoom").addEventListener("input", e => setZoom(zoomFromSlider(+e.target.value)));
  new ResizeObserver(() => drawLane()).observe($("#tl"));
}
let scrollRaf = 0;

/* ---------- inspector ---------- */
const SIG_GROUPS = [["Common", ["4/4", "3/4", "2/4", "2/2", "6/8", "9/8", "12/8", "3/8"]], ["Odd", ["5/4", "7/4", "5/8", "7/8", "11/8", "6/4", "3/2", "1/4"]],
  ["Long bars", ["12/4", "9/4", "8/4", "6/2", "4/2", "10/8", "13/8", "15/8"]], ["Sixteenths", ["5/16", "7/16", "9/16", "12/16"]]];
const UNIT_ORDER = ["16", "8", "8.", "4", "4.", "2", "2."];
function feelSeg(o){
  const f = E.feels(o); if (f.length < 2) return "";
  return `<div class="f"><span>Feel</span><div class="seg sm" style="flex:1" role="group" aria-label="Clicks per bar">${f.map(([v, k]) => `<button data-a="feel" data-v="${v}" aria-pressed="${o.clickOn === v}" title="${v === "groups" ? "One click per group: " + o.groups.join("+") : v === "bar" ? "Once a bar" : v === "double" ? "Twice a beat" : "Clicks per bar"}">in ${k}</button>`).join("")}</div></div>`;
}
function factsHTML(o, opts){
  const grouped = !E.simple(o) || o.den >= 8;
  return `<div class="facts">
    <label><small>Tempo</small><span class="tempoin"><select data-f="unit" aria-label="Beat note">${UNIT_ORDER.map(u => `<option value="${u}" ${u === o.unit ? "selected" : ""}>${E.USYM[u]}</option>`).join("")}</select><input type="number" class="num" data-f="bpm" value="${E.fmtBpm(o.bpm)}" min="10" max="600" step="0.01" aria-label="BPM"></span></label>
    <label><small>Meter</small><span class="sigbox"><input type="text" class="num" data-f="sig" value="${o.num}/${o.den}" autocomplete="off" aria-label="Time signature" aria-haspopup="listbox"><button type="button" class="sigdrop" tabindex="-1" aria-label="Show time signatures">▾</button></span></label>
    <label><small>Length</small><span class="tempoin"><input type="number" class="num" data-f="bars" value="${opts.bars}" min="1" step="1" aria-label="Bars"><span style="color:var(--muted)">bars</span></span></label>
    ${opts.noClick ? "<div></div>" : `<div><small>Click</small><button class="clk ${opts.mute ? "off" : "on"}" data-a="clk" aria-pressed="${!opts.mute}">${opts.mute ? "Off" : "On"}</button></div>`}
  </div>
  ${grouped ? `<div class="f"><span>Grouping</span><input type="text" class="num" data-f="groups" value="${o.groups.join("+")}" style="width:7em" aria-label="Beat grouping" title="How the beats group, e.g. 2+2+3"></div>` : ""}
  ${feelSeg(o)}`;
}
function summary(e, sec, sp){
  const bars = sp ? (sp.a === sp.b ? `bar ${sp.a}` : `bars ${sp.a}–${sp.b}`) : "";
  if (e.skip) return "Left out of the show. Its audio and click don't play.";
  if (e.kind === "click") return `Click only, no track, ${bars}.` + (e.cue ? " Waits for GO, then counts in." : "");
  const lf = (e.loopFrom | 0) || 1, nb = sec.bars - (e.skipStart || 0) - (e.skipEnd || 0), lt = (e.loopTo | 0) || nb, part = lf > 1 || lt < nb;
  const loopTxt = part ? ` (bars ${lf}–${lt} of it)` : "";
  const nb1 = sp ? `bar${nb > 1 ? "s" : ""} ${sp.a}${nb > 1 ? "–" + (sp.a + nb - 1) : ""}` : "";
  if (e.open) return `Plays ${nb1}, then loops${loopTxt} until the MD's GO. GO finishes the time through it's on, then carries on in time. In QLab and CueRunner it's a loop with a GO cue to leave it.`;
  if (e.safety) return `Plays ${nb1}${loopTxt} ${e.repeat} time${e.repeat > 1 ? "s" : ""} every night, then carries on by itself. GO during it moves on early. In QLab and CueRunner it's built into the audio, so there's nothing to press.`;
  if (e.repeat > 1) return `Plays ${nb1} ${e.repeat} times, built into the audio.`;
  return `Plays ${bars} once.` + (e.cue ? " Waits for GO first, with a count-in." : "");
}
let inspKey = "";
export function renderInsp(force){
  const el = $("#insp"), i = S().arr.findIndex(e => e.id === A.sel), e = S().arr[i];
  const key = snapshot() + "|" + A.sel + "|" + A.locked + "|" + A.multi.size;
  if (!force && key === inspKey) return; inspKey = key;
  const fk = focusKey();
  if (!e){ el.innerHTML = `<div class="empty">Click a part of the song to see how it plays and change it.</div>`; return; }
  const sp = spans()[i];
  if (A.multi.size){
    el.innerHTML = `<div class="ihead"><div class="nmbox"><b style="font-size:15px">${A.multi.size + 1} parts picked</b><div>Drag any of them to move them together.</div></div></div>
      <div class="btns"><button class="btn" data-a="none">Pick just one</button></div>`;
    return;
  }
  const lock = A.locked ? " disabled" : "";
  const cueCard = i === 0 ? "" : `<label class="chk"><input type="checkbox" data-f="cue" ${e.cue ? "checked" : ""}${lock}><span>Wait for GO before this part<small>Stops here; GO starts it with a count-in. Its own cue in QLab and CueRunner.</small></span></label>`;
  if (e.kind === "click"){
    el.innerHTML = `<div data-i="${i}" style="display:contents">
      <div class="ihead"><input class="mark" type="text" data-f="label" value="${esc(e.label || "+")}" maxlength="4" aria-label="Mark" style="color:#FFD60A"${lock}><div class="nmbox"><input type="text" data-f="name" value="${esc(e.name || "")}" placeholder="Name, e.g. Intro click" aria-label="Name"${lock}><div>${sp ? `Bars ${sp.a}–${sp.b}` : "Not playing"} · click only</div></div></div>
      <div class="card">${factsHTML(e, { bars: e.bars, noClick: true })}</div>
      <p class="summary">${esc(summary(e, null, sp))}</p>
      <div class="card">${cueCard}<div class="btns"><button class="btn sm" data-a="dup"${lock}>Duplicate</button><button class="btn sm danger" data-a="rmpart"${lock}>Remove</button></div></div></div>`;
    return refocus(fk);
  }
  const s = E.secById(e.sec); if (!s){ el.innerHTML = ""; return; }
  const m = O.modeOf(e), col = partCol(e, s), loopy = m === "vamp" || m === "safety";
  const nb = s.bars - (e.skipStart || 0) - (e.skipEnd || 0), lf = (e.loopFrom | 0) || 1, lt = (e.loopTo | 0) || nb;
  const plays = `<div class="seg" role="group" aria-label="Plays">${[["once", "Once"], ["repeat", "Repeat"], ["vamp", "Vamp"], ["safety", "Safety"], ["skip", "Skip"]].map(([v, l]) =>
    `<button data-a="mode" data-m="${v}" aria-pressed="${m === v}" style="${m === v ? `background:${v === "vamp" ? "#FF453A" : v === "repeat" ? "#30D158;color:#0B2614" : v === "skip" ? "#5A5A5E" : "#1A6FE6"}` : ""}"${lock}>${l}</button>`).join("")}</div>`;
  const times = m === "repeat" || e.safety ? `<div class="row"><span>Times</span><div class="stepper"><button data-a="rep" data-d="-1" aria-label="One fewer"${lock}>−</button><input type="number" class="num" data-f="repeat" value="${e.repeat}" min="1" max="99" aria-label="Times"${lock}><button data-a="rep" data-d="1" aria-label="One more"${lock}>+</button></div></div>` : "";
  const ends = loopy ? `<div style="display:flex;flex-direction:column;gap:6px"><span>Ends</span><div class="seg" role="group" aria-label="Ends">
      <button data-a="ends" data-m="count" aria-pressed="${!!e.safety}"${lock}>${e.safety ? `After ${e.repeat} time${e.repeat > 1 ? "s" : ""}` : "After set times"}</button>
      <button data-a="ends" data-m="go" aria-pressed="${!!e.open}"${lock}>On the MD's GO</button></div></div>` : "";
  const loopRow = loopy && nb > 1 ? `<div class="f"><span>Loops bars</span><input type="number" class="num" data-f="loopFrom" value="${lf}" min="1" max="${nb}" style="width:4em" aria-label="Loop from bar"${lock}> to <input type="number" class="num" data-f="loopTo" value="${lt}" min="1" max="${nb}" style="width:4em" aria-label="Loop to bar"${lock}> <span style="color:var(--muted)">of ${nb}</span></div>` : "";
  const fit = tl().fit && tl().fit[i];
  const warn = fit && fit.cut > 0.01 ? `<p class="summary warn">There isn't room for this in the recording before ${esc(fit.next || "the next section")}: ${fit.cut.toFixed(2)} s is cut.</p>` : "";
  const si = S().sections.indexOf(s), prev = S().sections[si - 1];
  E.computeSrc();
  const gap = prev ? s.start - prev.end : 0;
  const nudges = [["-beat", "−1 beat"], ["-0.01", "−10 ms"], ["-0.001", "−1 ms"], ["0.001", "+1 ms"], ["0.01", "+10 ms"], ["beat", "+1 beat"]].map(([d, t]) => `<button class="btn sm" data-a="off" data-off="${d}"${lock}>${t}</button>`).join("");
  el.innerHTML = `<div data-i="${i}" style="display:contents">
    <div class="ihead"><span class="mark" style="color:${col === "#3A3A3D" ? "#A1A1A6" : col === "#1A6FE6" ? "#64A8FF" : col}">${esc(s.label)}</span>
      <div class="nmbox"><input type="text" data-f="secname" value="${esc(s.name)}" placeholder="Section ${esc(s.label)}" aria-label="Section name"${lock}><div>${sp ? (sp.a === sp.b ? `Bar ${sp.a}` : `Bars ${sp.a}–${sp.b}`) : "Not playing"}${nb < s.bars ? ` · ${nb} of ${s.bars} bars` : ""}</div></div></div>
    <div class="card"><h3>Plays</h3>${plays}${times}${ends}${loopRow}</div>
    <div class="card">${factsHTML(s, { bars: s.bars, mute: s.mute })}</div>
    <p class="summary">${esc(summary(e, s, sp))}</p>${warn}
    <div class="card">${cueCard}
      <div class="btns"><button class="btn sm" data-a="lineup" title="Snap this section's beats onto the hits in the recording"${lock}>Line up</button><button class="btn sm" data-a="detect"${lock}>Find tempo</button><button class="btn sm" data-a="x2" title="Double the tempo"${lock}>×2</button><button class="btn sm" data-a="h2" title="Halve the tempo"${lock}>÷2</button></div></div>
    <details class="card" id="moreCard"${moreOpen ? " open" : ""}><summary>Position, rit. and editing</summary>
      <div style="display:flex;flex-direction:column;gap:8px">
      ${si === 0 ? `<div class="f"><span>Bar 1 at</span><input type="number" class="num" data-f="offset" value="${S().offset.toFixed(3)}" step="0.001" min="0" style="width:7em"${lock}> <span style="color:var(--muted);width:auto">s</span></div>`
        : `<div class="f"><span>Starts at</span><input type="text" class="num" data-f="start" value="${E.fmtT2(Math.max(0, s.start))}" style="width:7em" aria-label="Start time"${lock}></div>`}
      <div class="btns">${nudges}</div>
      <div class="btns"><button class="btn sm" data-a="here"${lock}>Start at playhead</button>${si === 0 ? `<button class="btn sm" data-a="all" data-d="-0.01"${lock}>Whole map −10 ms</button><button class="btn sm" data-a="all" data-d="0.01"${lock}>+10 ms</button>` : ""}</div>
      ${gap > 0.01 ? `<p class="note">${gap.toFixed(2)} s held with no click after ${esc(prev.label)}.</p>` : gap < -0.01 ? `<p class="note bad">${esc(prev.label)} runs ${(-gap).toFixed(2)} s into this section. Shorten ${esc(prev.label)} or move this start.</p>` : ""}
      <div class="f"><span>Rit. or accel. to</span><input type="number" class="num" data-f="rampTo" value="${E.hasRamp(s) ? E.fmtBpm(s.rampTo) : ""}" placeholder="steady" min="10" max="600" step="0.01" style="width:6em"${lock}></div>
      <div class="f"><span>Over the last</span><input type="number" class="num" data-f="rampBars" value="${E.hasRamp(s) ? E.clamp(Math.round(s.rampBars || s.bars), 1, s.bars) : ""}" placeholder="${Math.min(2, s.bars)}" min="1" max="${s.bars}" style="width:4em"${lock}> bars</div>
      <div class="f"><span>Leave out first</span><input type="number" class="num" data-f="skipStart" value="${e.skipStart || 0}" min="0" max="${s.bars - 1}" style="width:4em"${lock}> bars</div>
      <div class="f"><span>Leave out last</span><input type="number" class="num" data-f="skipEnd" value="${e.skipEnd || 0}" min="0" max="${s.bars - 1}" style="width:4em"${lock}> bars</div>
      <div class="btns"><button class="btn sm" data-a="insA"${lock}>+ Bar before</button><button class="btn sm" data-a="insB"${lock}>+ Bar after</button><button class="btn sm" data-a="merge"${O.canMerge(s) ? "" : " disabled"}${lock}>Merge with next</button></div>
      <div class="btns"><button class="btn sm" data-a="dup"${lock}>Play it again later</button><button class="btn sm danger" data-a="rmpart"${lock}>Remove from the song</button><button class="btn sm danger" data-a="delsec" title="Deletes this section from the click map: its bars, audio and click"${lock}>Delete section</button></div>
      </div></details>
  </div>`;
  refocus(fk);
}
let moreOpen = false;
function focusKey(){ const a = document.activeElement; return a && a.closest && a.closest("#insp") && a.dataset.f ? a.dataset.f : null; }
function refocus(f){ if (!f) return; const el = document.querySelector(`#insp [data-f="${f}"]`); if (el) el.focus(); }
function inspEntry(){ return entById(A.sel); }
function wireInsp(){
  const el = $("#insp");
  el.addEventListener("toggle", e => { if (e.target.id === "moreCard") moreOpen = e.target.open; }, true);
  el.addEventListener("click", ev => {
    const a = ev.target.closest("[data-a]"); if (!a) return;
    const en = inspEntry(); const act = a.dataset.a;
    if (act === "none"){ A.multi.clear(); render(); return; }
    if (!en) return;
    const s = en.kind === "sec" ? E.secById(en.sec) : null, o = s || en;
    if (act === "mode"){ O.setMode(en, a.dataset.m); if (a.dataset.m !== "once") stepDone("vamps"); return; }
    if (act === "ends"){ O.setEnds(en, a.dataset.m === "go"); stepDone("vamps"); return; }
    if (act === "rep"){ O.setPart(en, "repeat", (en.repeat || 1) + +a.dataset.d); return; }
    if (act === "feel"){ s ? O.setSec(s, "clickOn", a.dataset.v) : O.setPart(en, "clickOn", a.dataset.v); return; }
    if (act === "clk"){ if (s) O.setSec(s, "mute", !s.mute); return; }
    if (act === "dup") return O.duplicatePart(en);
    if (act === "rmpart") return O.removePart(en);
    if (!s) return;
    if (act === "lineup"){ O.lineUp(s).then(() => { if (S().sections[0] === s) stepDone("lineup"); }); return; }
    if (act === "detect"){ O.detectSection(s).then(() => stepDone("tempo")); return; }
    if (act === "x2" || act === "h2"){ O.tempoX(s, act === "x2"); stepDone("tempo"); return; }
    if (act === "off"){ O.nudge(s, a.dataset.off); if (S().sections[0] === s) stepDone("lineup"); return; }
    if (act === "all"){ O.moveAll(+a.dataset.d); stepDone("lineup"); return; }
    if (act === "here"){ O.startSecAt(s, O.srcPlayhead()); if (S().sections[0] === s) stepDone("lineup"); return; }
    if (act === "insA") return O.insertSection(s, "above");
    if (act === "insB") return O.insertSection(s, "below");
    if (act === "merge") return O.mergeNext(s);
    if (act === "delsec"){ ask(`Delete section ${s.label} from the click map? Its bars, audio and click go. Undo brings it back.`, "Delete").then(y => { if (y) O.deleteSection(s); }); return; }
  });
  el.addEventListener("change", ev => {
    const f = ev.target.dataset.f; if (!f) return;
    const en = inspEntry(); if (!en) return;
    const s = en.kind === "sec" ? E.secById(en.sec) : null, v = ev.target.type === "checkbox" ? ev.target.checked : ev.target.value;
    if (f === "secname") return O.setSec(s, "name", v);
    if (f === "cue") return O.setPart(en, "cue", v);
    if (f === "offset"){ mut(() => { S().offset = Math.max(0, +v || 0); E.pin(S().sections[0].id, S().offset); }); stepDone("lineup"); return; }
    if (f === "start") return O.setStart(s, v);
    if (s && ["bpm", "unit", "sig", "groups", "bars", "rampTo", "rampBars"].includes(f)){ O.setSec(s, f, v); if (f === "bpm" || f === "unit") stepDone("tempo"); return; }
    O.setPart(en, f, v);
  });
}

/* ---------- time signature picker ---------- */
let sigFor = null, sigHi = -1, sigQuiet = 0;
function openSig(inp){
  const pop = $("#sigPop"); sigFor = inp; sigHi = -1;
  const cur = inp.value.replace(/\s/g, "");
  pop.innerHTML = SIG_GROUPS.map(([h, list]) => `<h5>${h}</h5><div class="sg">${list.map(v => `<button type="button" role="option" data-sig="${v}" class="${v === cur ? "on" : ""}" aria-selected="${v === cur}">${v}</button>`).join("")}</div>`).join("") + `<p>Or type any other, like 13/16, then press Enter.</p>`;
  pop.hidden = false;
  const r = inp.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  let top = r.bottom + 4; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 4);
  pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px"; pop.style.top = top + "px";
}
function closeSig(){ sigFor = null; $("#sigPop").hidden = true; }
function pickSig(v){ const inp = sigFor; closeSig(); if (!inp) return; sigQuiet = Date.now(); inp.value = v; inp.dispatchEvent(new Event("change", { bubbles: true })); }
function wireSig(){
  document.addEventListener("focusin", e => { if (e.target.matches('input[data-f="sig"]') && !e.target.disabled && Date.now() - sigQuiet > 400) openSig(e.target); });
  document.addEventListener("mousedown", e => {
    const drop = e.target.closest(".sigdrop");
    if (drop){ e.preventDefault(); const inp = drop.parentElement.querySelector("input"); if (inp.disabled) return; if (sigFor === inp) closeSig(); else { inp.focus(); openSig(inp); } return; }
    const opt = e.target.closest("#sigPop [data-sig]"); if (opt){ e.preventDefault(); pickSig(opt.dataset.sig); return; }
    if (e.target.closest("#sigPop")){ e.preventDefault(); return; }
    if (sigFor && e.target !== sigFor) closeSig();
  });
  document.addEventListener("keydown", e => {
    if (!sigFor || e.target !== sigFor) return;
    const opts = [...$("#sigPop").querySelectorAll("[data-sig]")];
    if (e.key === "Escape"){ e.preventDefault(); closeSig(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp"){ e.preventDefault(); sigHi = (sigHi + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length; opts.forEach((o, i) => o.classList.toggle("hi", i === sigHi)); return; }
    if (e.key === "Enter" && sigHi >= 0){ e.preventDefault(); pickSig(opts[sigHi].dataset.sig); return; }
    if (e.key === "Enter"){ sigQuiet = Date.now(); closeSig(); return; }
  }, true);
  window.addEventListener("resize", closeSig);
}

/* ---------- menus ---------- */
let popOpen = null;
export function openPop(id, btn){
  const was = popOpen && popOpen.pop.id === id; closePop(); if (was) return;
  const pop = $("#" + id); renderMenus(); pop.hidden = false; btn.setAttribute("aria-expanded", "true"); popOpen = { pop, btn };
  const r = btn.getBoundingClientRect(), w = pop.offsetWidth;
  pop.style.left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + "px"; pop.style.top = (r.bottom + 6) + "px";
}
export function closePop(){ if (!popOpen) return; popOpen.pop.hidden = true; popOpen.btn.setAttribute("aria-expanded", "false"); popOpen = null; }
const segHTML = (opts, cur, attr) => opts.map(([v, l]) => `<button data-${attr}="${v}" aria-pressed="${String(v) === String(cur)}">${l}</button>`).join("");
function renderMenus(){
  const s = S().set;
  const ci = (s.ciClicks | 0) > 0 ? "c" + s.ciClicks : "b" + (s.countIn | 0);
  $("#ciSeg").innerHTML = segHTML([["b0", "None"], ["b1", "1 bar"], ["b2", "2 bars"], ["c2", "2 clicks"], ["c4", "4 clicks"]], ci, "ci");
  $("#soundSeg").innerHTML = segHTML([["beep", "Beep"], ["wood", "Woodblock"], ["low", "Low"]], s.sound, "snd");
  $("#subSeg").innerHTML = segHTML([[1, "Off"], [2, "8ths"], [3, "Triplets"], [4, "16ths"]], s.sub || 1, "sub");
  $("#setAccent").checked = !!s.accent; $("#setClickVol").value = s.clickVol; $("#setTrackVol").value = s.trackVol; $("#setSplit").checked = !!s.split;
  $("#qlName").value = s.qlName || ""; $("#qlName").placeholder = A.track && !A.track.demo ? A.track.name : "Song name";
  $("#qlNum").value = s.qlNum || "1";
  $("#qlTrackSeg").innerHTML = segHTML([["none", "Click only"], ["foh", "Track to FOH"], ["mix", "Mixed"]], ["foh", "mix"].includes(s.qlTrack) ? s.qlTrack : "none", "qt");
  $("#qlRoute").textContent = E.qlRouting();
  $("#showExport").hidden = SHOW.songs.length < 2;
  if (!$("#exportPop").hidden || popOpen && popOpen.pop.id === "exportPop") renderPreview();
}
function renderPreview(){
  const el = $("#qlPreview");
  let cues; try { cues = A.track && S().arr.length ? E.qlabPlan() : []; } catch(e){ cues = []; }
  let go = 0;
  el.innerHTML = cues.map(c => `<div class="${c.type !== "audio" ? "dv" : ""}"><span class="g num">GO ${++go}</span><span class="q num">${esc(c.num)}</span><span>${c.type !== "audio" ? "" : `<b>${esc(c.name)}</b> `}${esc(c.what)}</span></div>`).join("") || `<div>No cues: there's no click in this song yet.</div>`;
}
function wireMenus(){
  [["ciBtn", "ciPop"], ["clickBtn", "clickPop"], ["exportBtn", "exportPop"], ["moreBtn", "morePop"]].forEach(([b, p]) => $("#" + b).addEventListener("click", e => { e.stopPropagation(); openPop(p, e.currentTarget); }));
  document.addEventListener("mousedown", e => { if (popOpen && !e.target.closest(".pop") && e.target !== popOpen.btn && !popOpen.btn.contains(e.target)) closePop(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && popOpen) closePop(); });
  const after = () => { renderMenus(); renderHeader(); };
  $("#ciPop").addEventListener("click", e => { const b = e.target.closest("[data-ci]"); if (!b) return; const v = b.dataset.ci, k = +v.slice(1); mut(() => { if (v[0] === "c") S().set.ciClicks = k; else { S().set.ciClicks = 0; S().set.countIn = k; } }, { free: true }); after(); });
  $("#ciBars").addEventListener("change", e => { const v = E.clamp(Math.round(+e.target.value || 0), 0, 16); mut(() => { S().set.ciClicks = 0; S().set.countIn = v; }, { free: true }); e.target.value = ""; after(); });
  $("#ciClicks").addEventListener("change", e => { const v = E.clamp(Math.round(+e.target.value || 0), 0, 32); mut(() => { S().set.ciClicks = v; if (!v) S().set.countIn = 0; }, { free: true }); e.target.value = ""; after(); });
  $("#clickPop").addEventListener("click", e => {
    const a = e.target.closest("[data-snd]"), b = e.target.closest("[data-sub]");
    if (a){ mut(() => S().set.sound = a.dataset.snd, { free: true }); PL.previewClick(); after(); }
    if (b){ mut(() => S().set.sub = +b.dataset.sub, { free: true }); after(); }
  });
  $("#tryClick").onclick = () => PL.previewClick();
  $("#setAccent").onchange = e => { mut(() => S().set.accent = e.target.checked, { free: true }); after(); };
  ["ClickVol", "TrackVol"].forEach(k => $("#set" + k).addEventListener("input", e => { S().set[k[0].toLowerCase() + k.slice(1)] = +e.target.value; PL.applyMix(); saveLocal(); }));
  $("#setSplit").onchange = e => { S().set.split = e.target.checked; PL.applyMix(); saveLocal(); };
  $("#qlName").addEventListener("change", e => { mut(() => S().set.qlName = e.target.value, { free: true }); after(); });
  $("#qlNum").addEventListener("change", e => { mut(() => S().set.qlNum = E.ascii(e.target.value) || "1", { free: true }); after(); });
  $("#qlTrackSeg").addEventListener("click", e => { const b = e.target.closest("[data-qt]"); if (!b) return; mut(() => S().set.qlTrack = b.dataset.qt, { free: true }); after(); });
  const exp = fn => async () => { closePop(); await fn(); stepDone("export"); };
  $("#qlabBtn").onclick = exp(() => X.exportQlab(false));
  $("#qlabShowBtn").onclick = exp(() => X.exportQlab(true));
  $("#crBtn").onclick = exp(() => X.exportCueRunner(false));
  $("#crShowBtn").onclick = exp(() => X.exportCueRunner(true));
  $("#filesBtn").onclick = exp(() => X.exportFiles({ click: $("#exClick").checked, split: $("#exSplit").checked, mix: $("#exMix").checked, track: $("#exTrack").checked, midi: $("#exMidi").checked }));
  const m = fn => () => { closePop(); fn(); };
  $("#undoBtn").onclick = m(undo); $("#redoBtn").onclick = m(redoIt);
  $("#lockBtn").onclick = m(() => { setLocked(!A.locked); toast(A.locked ? "Locked. Nothing can be changed until you unlock it." : "Unlocked."); });
  $("#openProjBtn").onclick = m(() => $("#projIn").click());
  $("#projIn").addEventListener("change", e => { if (e.target.files[0]) X.openProject(e.target.files[0]); e.target.value = ""; });
  $("#saveProjBtn").onclick = m(X.saveProject);
  $("#resetBtn").onclick = m(() => ask("Put the parts back in the recording's order, each playing once? Vamps, repeats and click bars you added are cleared. Undo brings them back.", "Reset").then(y => { if (y) O.resetOrder(); }));
  $("#keepLenBtn").onclick = m(() => { PL.stopIfPlaying(); S().set.straight = !S().set.straight; invalidate(); saveLocal(); render(); toast(S().set.straight ? "The song keeps its length: the track plays straight through and only the click follows the parts." : "The track follows the parts: repeats and vamps play its audio again."); });
  $("#anchorBtn").onclick = m(() => { mut(() => S().set.anchor = S().set.anchor === false, { free: true }); toast(S().set.anchor !== false ? "Editing a section won't move the others." : "Sections are chained: making one longer pushes the rest later."); });
  $("#lettersBtn").onclick = m(() => mut(() => S().set.autoLabel = S().set.autoLabel === false));
  $("#demoBtn").onclick = m(() => { openDemo(); toast("The demo song. Add your own tracks with + on the left."); });
}

/* ---------- tools under the timeline ---------- */
function renderTaps(){
  const f = PL.tapFit(), n = A.taps.length;
  $("#tapInfo").textContent = n ? `${n} taps${f ? " · " + f.bpm.toFixed(1) + " bpm" : " · keep going"}` : "";
  $("#tapInfo").hidden = !n; $("#tapApply").hidden = !f; $("#tapStart").hidden = !n; $("#tapClear").hidden = !n;
}
export function doTap(){ const b = $("#tapBtn"); b.classList.add("hit"); setTimeout(() => b.classList.remove("hit"), 90); if (PL.tap()) renderTaps(); else if (!PL.playing()) toast("Start playback, then tap along on the beat with T."); }
function wireTools(){
  $("#splitBtn").onclick = () => O.splitAtPlayhead();
  $("#tapBtn").onclick = doTap;
  $("#tapClear").onclick = () => { A.taps = []; renderTaps(); };
  $("#tapApply").onclick = () => { O.tapApply(PL.tapFit()); stepDone("tempo"); };
  $("#tapStart").onclick = () => O.tapStart(PL.tapFit());
  $("#introBtn").onclick = () => O.addIntro();
  $("#clickBarsBtn").onclick = () => O.addClickBars();
  $("#lineAllBtn").onclick = () => O.lineUpAll().then(() => stepDone("lineup"));
  $("#help").innerHTML = `<kbd>Space</kbd> play/pause · <kbd>G</kbd> GO · <kbd>T</kbd> tap tempo · <kbd>S</kbd> split at the playhead · <kbd>Home</kbd> back to the start · <kbd>⌘Z</kbd> undo. Drag a green start line onto the hit to line it up; the rest stay put. Drag a part to move it in the running order; Option-drag slides it along the recording. Shift- or ⌘-click picks several parts.`;
}

/* ---------- transport ---------- */
function wireTransport(){
  $("#playBtn").onclick = () => PL.playing() ? PL.stop() : PL.play();
  $("#stopBtn").onclick = () => { const was = PL.playing(); PL.stop(); if (!was){ A.playhead = 0; } updateReadout(); follow(); };
  $("#homeBtn").onclick = () => { const was = PL.playing(); PL.stopIfPlaying(); A.playhead = 0; $("#tl").scrollLeft = 0; updateReadout(); if (was) PL.play(); };
  $("#goBtn").onclick = () => PL.goPress();
  document.querySelectorAll(".transport button, #goBtn").forEach(b => b.addEventListener("mouseup", () => b.blur()));
}
export function playState(on){
  $("#playGlyph").setAttribute("d", on ? "M4 3h3.6v12H4zM10.4 3H14v12h-3.6z" : "M5 3l10 6-10 6z");
  $("#playBtn").setAttribute("aria-label", on ? "Pause" : "Play"); $("#playBtn").classList.toggle("on", on);
  if (!on) updateReadout();
}
export function position(lp){ if (lp){ updateReadout(lp); follow(); } else updateReadout(); }

/* ---------- everything ---------- */
export function render(){
  if (!S()) return;
  invalidate();
  if (!S().arr.some(e => e.id === A.sel)) A.sel = S().arr[0] ? S().arr[0].id : null;
  for (const id of [...A.multi]) if (!S().arr.some(e => e.id === id)) A.multi.delete(id);
  renderHeader(); renderSongs(); renderSteps(); drawLane(); renderInsp(); updateReadout();
  if (popOpen) renderMenus();
}
export function wire(){
  wireSongs(); wireTimeline(); wireInsp(); wireSig(); wireMenus(); wireTools(); wireTransport();
  $("#addSongBtn").onclick = () => $("#fileIn").click();
  $("#fileIn").addEventListener("change", e => { addSongs(e.target.files); e.target.value = ""; });
  $("#steps").addEventListener("click", e => { const b = e.target.closest("[data-step]"); if (b) stepClick(b.dataset.step); });
  // drop tracks (or a click map) anywhere
  let dragN = 0;
  const isFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  window.addEventListener("dragenter", e => { if (!isFiles(e)) return; dragN++; $("#dropZone").hidden = false; });
  window.addEventListener("dragleave", e => { if (!isFiles(e)) return; if (--dragN <= 0){ dragN = 0; $("#dropZone").hidden = true; } });
  window.addEventListener("dragover", e => { if (isFiles(e)) e.preventDefault(); });
  window.addEventListener("drop", e => {
    if (!isFiles(e)) return; e.preventDefault(); dragN = 0; $("#dropZone").hidden = true;
    const files = [...e.dataTransfer.files], proj = files.find(f => /\.json$/i.test(f.name)), audio = files.filter(f => !/\.json$/i.test(f.name));
    if (proj) X.openProject(proj); if (audio.length) addSongs(audio);
  });
  // keys
  document.addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z"){ if (e.target.matches("input[type=text]")) return; e.preventDefault(); e.shiftKey ? redoIt() : undo(); return; }
    if (e.target.matches("input, select, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (e.code === "Space"){ e.preventDefault(); if (e.repeat) return; PL.playing() ? PL.stop() : PL.play(); }
    else if (k === "g") PL.goPress();
    else if (k === "t") doTap();
    else if (k === "s") O.splitAtPlayhead();
    else if (e.key === "Home") $("#homeBtn").click();
  });
  document.addEventListener("keyup", e => { if (e.code === "Space" && e.target.matches("button, label")) e.preventDefault(); });
  window.addEventListener("beforeunload", () => saveNow());
}
