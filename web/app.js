// Game shell: loads the WASM sim, runs the fixed-timestep loop, handles input, persistence and audio.
import { createSim, EV, CMD, ACT } from './sim.js';

const root = document.getElementById('app');
const css = document.createElement('link');
css.rel = 'stylesheet'; css.href = 'ui.css';
document.head.append(css);
const [store, audio, { createRenderer }, { createUI }] = await Promise.all([import('./store.js'), import('./audio.js'), import('./render.js'), import('./ui.js')]);

const STEP = 100; // 10 Hz fixed sim step, in ms
const SPEED = [0, 1, 3, 20];
const TOPIC_LINES = ['Nice weather lately!', "How's work going?", "I'm craving pasta.", 'Any hobbies lately?', 'Heard the latest gossip?', "What's your dream?"];
const LINES = [null, ['Knock knock!', 'Heard a good one!', 'Why did the Sim cross the lot?'], ['You look great today.', 'Come here often?'], ['Come here, you!'], ["That's not fair!", 'You never listen!']];
const REASON = ['', 'is busy', 'lacks the skill', "can't afford it", "doesn't need it", "can't get there", 'is unavailable', 'blocked'];
const SOCIAL_RESULT = ['chatted', 'joked', 'flirted', 'hugged', 'argued'];

let defsText = await (await fetch('defs.json')).text();
const mod = await store.kvGet('mod').catch(() => null);
if (mod) defsText = mod;
const wasm = await (await fetch('sim.wasm')).arrayBuffer();
let sim;
try { sim = await createSim(wasm, defsText); } catch (e) { if (!mod) throw e; console.warn('mod rejected, using default defs', e); await store.kvDel('mod'); defsText = await (await fetch('defs.json')).text(); sim = await createSim(wasm, defsText); }
const defs = JSON.parse(defsText);

const newCanvas = () => { const c = document.createElement('canvas'); c.id = 'view'; return c; };
let view = newCanvas();
root.innerHTML = '';
root.append(view);
// WebGPU is the primary renderer. Canvas2D is the fallback when WebGPU is missing or fails (or with ?renderer=2d).
let renderer = null;
if (navigator.gpu && new URLSearchParams(location.search).get('renderer') !== '2d') {
  try { renderer = await (await import('./render-gpu.js')).createGPURenderer(view, defs); } catch (e) { console.warn('WebGPU unavailable, falling back to Canvas2D:', e); view.remove(); view = newCanvas(); root.append(view); }
}
if (!renderer) { renderer = createRenderer(view, defs); renderer.kind = 'canvas2d'; }
const app = {
  defs, sim, renderer, snap: null, prev: null, layout: null, speech: {}, occ: new Uint8Array(1024),
  state: { sel: 0, speed: 1, mode: 'live', tool: { kind: 'none', di: 0, rot: 0, floor: 1, cat: 'All' }, t: 0, ambient: false, showDetail: innerWidth > 760, lastSave: 0, hover: null },
};
const ui = createUI(app, root);
app.ui = ui;
const S = app.state;

// ---------- start / load ----------
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
sim.init(newSeed());
let loaded = false, loadError = 0;
// If an autosave exists but won't load (corrupt, or made under different
// mod defs), protect it: autosave must not overwrite it with the fresh
// game until the player explicitly starts a new game or imports a save.
let saveBlocked = false;
try {
  const saved = await store.kvGet('autosave');
  if (saved) {
    loadError = sim.load(saved);
    if (loadError === 0) loaded = true;
    else saveBlocked = true;
  }
} catch (e) { console.warn('autosave unavailable', e); }

function refreshLayout() {
  app.layout = sim.layout();
  app.occ.fill(0);
  for (const o of app.layout.objects) {
    const d = defs.objects[o.def], w = o.rot % 2 ? d.h : d.w, h = o.rot % 2 ? d.w : d.h;
    for (let y = o.y; y < o.y + h; y++) for (let x = o.x; x < o.x + w; x++) if (x >= 0 && y >= 0 && x < 32 && y < 32) app.occ[y * 32 + x] = 1;
  }
}
function resetView() { app.snap = sim.snapshot(); app.prev = null; refreshLayout(); S.sel = Math.min(S.sel, app.snap.n - 1); ui.rebuild(); }
resetView();
if (loaded) ui.toast('Loaded your autosave');
else if (saveBlocked) ui.toast(loadError === 4
  ? 'Your autosave was made with different game content (mod?) and was not loaded. It is protected from autosave overwrite; reset the mod or start a new game.'
  : 'Your autosave could not be loaded and is protected from autosave overwrite. Start a new game to replace it.');
else { ui.toast('Welcome! Click an object to give your Sim something to do.'); }
if (!mod) renderer.cam.zoom = Math.min(1.3, Math.max(.7, innerWidth / 1100));
{ const s = app.snap.sims[0]; renderer.cam.x = 14; renderer.cam.y = 13; void s; }

// ---------- commands & state changes ----------
app.setSpeed = (s) => { S.speed = s; };
app.setMode = (m) => { S.mode = m; S.tool = { ...S.tool, kind: 'none' }; ui.closeMenu(); ui.refreshBuild(true); };
app.setTool = (k) => { S.tool.kind = k; S.mode = 'build'; ui.refreshBuild(true); };
app.select = (i, focus) => { S.sel = i; if (focus) app.focus(); };
app.focus = () => { const s = app.snap.sims[S.sel]; if (s && s.act !== ACT.AWAY) { renderer.cam.x = s.x; renderer.cam.y = s.y; } };
app.toggleAmbient = () => { S.ambient = audio.setAmbient(!S.ambient, nightFactor(app.snap.minute) > .5); ui.toast('Ambient sound ' + (S.ambient ? 'on' : 'off')); };
app.cycleWalls = () => { renderer.cam.walls = (renderer.cam.walls + 1) % 3; ui.toast('Walls: ' + ['down', 'half height', 'full height'][renderer.cam.walls]); };
app.toggleDetail = () => { S.showDetail = S.showDetail === false; };
app.saveNow = async (toast) => {
  if (saveBlocked) { if (toast) ui.toast('Autosave is protecting an unloadable save; start a new game to replace it'); return; }
  try { await store.kvSet('autosave', sim.save()); S.lastSave = Date.now(); if (toast) ui.toast('Game saved'); } catch (e) { ui.toast('Save failed: ' + e.message); }
};
app.exportSave = () => { store.downloadText(`hearthsim-day${app.snap.day + 1}.json`, sim.save()); ui.toast('Save exported'); };
app.importSave = async () => {
  const text = await store.pickFile();
  if (!text) return;
  const r = sim.load(text);
  if (r === 0) { saveBlocked = false; resetView(); ui.toast('Save imported'); app.saveNow(); } else ui.toast(['', 'That file is not a valid save', 'Not a Hearthsim save file', 'Save version not supported', 'Save was made with different game content (mod?)'][r] || 'Import failed');
};
app.newGame = () => { saveBlocked = false; sim.init(newSeed()); S.sel = 0; resetView(); app.saveNow(); ui.toast('New game started'); };
app.loadMod = async () => {
  const text = await store.pickFile();
  if (!text) return;
  try { await createSim(wasm, text); } catch (e) { return ui.toast(String(e.message).slice(0, 120)); }
  await store.kvSet('mod', text); await app.saveNow(); location.reload();
};
app.resetMod = async () => { await store.kvDel('mod'); await app.saveNow(); location.reload(); };

// ---------- events ----------
const name = (i) => app.layout.sims[i]?.name || '?';
function handleEvents(evs) {
  for (const e of evs) {
    const mine = e.a === S.sel;
    switch (e.k) {
      case EV.START: { const it = defs.objects[e.b]?.interactions[e.c]; if (it?.sound) audio.play(it.sound, mine ? 1 : .45); break; }
      case EV.LEVELUP: ui.toast(`${name(e.a)} reached ${defs.skills[e.b]} level ${e.c}!`); audio.play('levelup', mine ? 1 : .5); break;
      case EV.SPEAK: { const lines = e.c === 0 ? [TOPIC_LINES[e.b]] : LINES[e.c]; app.speech[e.a] = { text: lines[e.b % lines.length], until: S.t + 3400 }; audio.play('chat', .4); break; }
      case EV.SOCIAL: { const kind = Math.floor(e.c / 10), good = e.c % 10; app.speech[e.a] = { text: good ? ['Ha!', 'Nice.', 'Aww.', '<3', 'Hm.'][kind] || 'Nice.' : ['', 'Tough crowd...', 'Awkward.', 'Ugh.', '!!'][kind] || 'Hmm.', until: S.t + 2000 }; if (e.a === S.sel || e.b === S.sel || kind === 2) ui.toast(`${name(e.a)} ${SOCIAL_RESULT[kind]} with ${name(e.b)}${good ? '' : ' (it went badly)'}`); break; }
      case EV.PAY: ui.toast(e.c ? `${name(e.a)} earned §${e.b} from a creation` : `${name(e.a)} was paid §${e.b}`); audio.play('coin', .7); break;
      case EV.BILL: ui.toast(`Weekly bills: -§${e.a}`); audio.play('bill'); break;
      case EV.PROMOTE: ui.toast(`${name(e.a)} got promoted!`); refreshLayout(); break;
      case EV.ACCIDENT: ui.toast(`${name(e.a)} had an accident!`); break;
      case EV.PASSOUT: ui.toast(`${name(e.a)} collapsed from exhaustion`); break;
      case EV.STUCK: ui.toast(`${name(e.a)} got stuck; recovered by teleport (logged)`); console.warn('stuck recovery', e); break;
      case EV.LEAVE: ui.toast(`${name(e.a)} left for ${app.layout.sims[e.a]?.job === 'School' ? 'school' : 'work'}`); break;
      case EV.HOME: ui.toast(`${name(e.a)} is home`); break;
      case EV.CMDLOG_FULL: ui.toast('Replay log is full; replay from seed will diverge from here'); console.warn('cmd_log cap reached', e); break;
      case EV.NEWDAY: break;
      case EV.BUILD: audio.play('build'); break;
      case EV.REJECT: if (e.b !== 4 && e.b !== 1 || mine) { if (mine || e.a < 0) audio.play('reject', .6); if (e.a >= 0 && e.b !== 4) ui.toast(`${name(e.a)} ${REASON[e.b] || "can't do that"}`); else if (e.a < 0) ui.toast(e.b === 3 ? "Can't afford that" : "Can't build there"); } break;
      default:
    }
  }
}

// ---------- input ----------
const ptrs = new Map();
let drag = null, pinch = null;
const world = (e) => renderer.screenToWorld(e.clientX, e.clientY);
const clampT = (v) => Math.max(0, Math.min(31, Math.floor(v)));
function edgeAt(wx, wy) {
  const tx = Math.floor(wx), ty = Math.floor(wy), fx = wx - tx, fy = wy - ty;
  if (Math.min(fy, 1 - fy) <= Math.min(fx, 1 - fx)) { const y = ty + (fy > .5 ? 1 : 0); return { horiz: 1, x: tx, y, pts: [tx, y, tx + 1, y], ok: tx >= 0 && tx < 32 && y >= 0 && y <= 32 }; }
  const x = tx + (fx > .5 ? 1 : 0);
  return { horiz: 0, x, y: ty, pts: [x, ty, x, ty + 1], ok: ty >= 0 && ty < 32 && x >= 0 && x <= 32 };
}
const cornerAt = (wx, wy) => [Math.max(0, Math.min(32, Math.round(wx))), Math.max(0, Math.min(32, Math.round(wy)))];
function wallEdges(a, b) {
  const out = [];
  if (Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])) { for (let x = Math.min(a[0], b[0]); x < Math.max(a[0], b[0]); x++) out.push({ horiz: 1, x, y: a[1] }); }
  else for (let y = Math.min(a[1], b[1]); y < Math.max(a[1], b[1]); y++) out.push({ horiz: 0, x: a[0], y });
  return out;
}
const snapEnd = (a, w) => { const c = cornerAt(w[0], w[1]); return Math.abs(c[0] - a[0]) >= Math.abs(c[1] - a[1]) ? [c[0], a[1]] : [a[0], c[1]]; };
function ghostFor(wx, wy) {
  const t = S.tool, d = defs.objects[t.di], w = t.rot % 2 ? d.h : d.w, h = t.rot % 2 ? d.w : d.h;
  const x = Math.round(wx - w / 2), y = Math.round(wy - h / 2);
  let ok = x >= 0 && y >= 0 && x + w <= 32 && y + h <= 32 && app.snap.funds >= d.price;
  for (let yy = y; ok && yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (app.occ[yy * 32 + xx] || app.snap.sims.some((s) => s.act !== ACT.AWAY && s.tx === xx && s.ty === yy)) ok = false;
  return { di: t.di, x, y, rot: t.rot, ok };
}
function toolOverlay() {
  const t = S.tool, hv = S.hover, ov = { kind: t.kind };
  if (S.mode !== 'build' || !hv) return ov;
  if (t.kind === 'place') ov.ghost = ghostFor(hv[0], hv[1]);
  if (drag?.mode === 'wall') ov.wall = { x0: drag.a[0], y0: drag.a[1], x1: drag.b[0], y1: drag.b[1], val: t.kind === 'erase' ? 0 : 1 };
  else if (t.kind === 'door' || t.kind === 'window' || t.kind === 'wall' || t.kind === 'erase') { const e = edgeAt(hv[0], hv[1]); if (t.kind === 'door' || t.kind === 'window') ov.edge = { x0: e.pts[0], y0: e.pts[1], x1: e.pts[2], y1: e.pts[3] }; else { const c = cornerAt(hv[0], hv[1]); ov.edge = { x0: c[0] - .15, y0: c[1], x1: c[0] + .15, y1: c[1] }; } }
  return ov;
}

function onClick(px, py, button) {
  ui.closeMenu();
  const f = frameObj(), hit = renderer.pick(px, py, f), sel = S.sel, snap = app.snap;
  const t = S.tool;
  if (S.mode === 'build') {
    if (t.kind === 'place' && hit) { const g = ghostFor(...S.hover); if (g.ok) sim.cmd(CMD.PLACE, g.di, g.x, g.y, g.rot); else audio.play('reject', .5); }
    else if (t.kind === 'sell') { if (hit.type === 'obj') { const d = defs.objects[hit.def]; sim.cmd(CMD.SELL, hit.id); ui.toast(`Sold ${d.name} for §${Math.floor(d.price / 2)}`); } }
    else if (t.kind === 'door' || t.kind === 'window') { const e = edgeAt(...S.hover); if (e.ok) sim.cmd(CMD.EDGE, e.x, e.y, e.horiz * 10 + (t.kind === 'door' ? 2 : 3)); }
    else if (t.kind === 'none' && hit.type === 'sim') app.select(hit.index);
    return;
  }
  if (hit.type === 'sim') {
    if (hit.index === sel) return;
    const me = app.layout.sims[sel].name, other = app.layout.sims[hit.index].name;
    ui.menuAt(px, py, other, [{ label: `Select ${other}`, run: () => app.select(hit.index) },
      ...ui.SOCIAL.map((n, k) => ({ label: `${n} with ${other}`, sub: me, run: () => sim.cmd(CMD.SOCIAL, sel, hit.index, k) }))]);
  } else if (hit.type === 'obj') {
    const d = defs.objects[hit.def], s = snap.sims[sel];
    if (!d.interactions.length) return ui.toast(`${d.name} is decoration. It adds to the room score.`);
    ui.menuAt(px, py, d.name, d.interactions.map((it, ii) => {
      const lock = Object.entries(it.min_skill || {}).find(([k, v]) => s.lv[defs.skills.indexOf(k)] < v);
      const poor = it.cost > snap.funds;
      return { label: it.name, sub: lock ? `Needs ${lock[0]} ${lock[1]}` : it.cost ? `§${it.cost}` : '', disabled: !!lock || poor, tip: poor ? 'Not enough funds' : '', run: () => { audio.play('click', .5); sim.cmd(CMD.QUEUE, sel, hit.id, ii); } };
    }));
  } else if (hit.type === 'ground') {
    const x = Math.floor(hit.wx), y = Math.floor(hit.wy);
    if (x >= 0 && y >= 0 && x < 32 && y < 32) sim.cmd(CMD.MOVE, sel, x, y);
  }
}

view.addEventListener('contextmenu', (e) => e.preventDefault());
view.addEventListener('pointerdown', (e) => {
  audio.ensure();
  view.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; if (drag) drag.moved = true; if (drag?.mode === 'wall') drag.mode = 'pan'; return; }
  const t = S.tool;
  const w = world(e);
  S.hover = w;
  drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, button: e.button, moved: false, mode: 'pan' };
  if (e.button === 0 && S.mode === 'build') {
    if (t.kind === 'wall' || t.kind === 'erase') { drag.mode = 'wall'; drag.a = cornerAt(w[0], w[1]); drag.b = drag.a; }
    else if (t.kind === 'floor') { drag.mode = 'paint'; paint(w); }
  }
});
let lastPaint = -1;
function paint(w) {
  const x = clampT(w[0]), y = clampT(w[1]);
  if (w[0] < 0 || w[1] < 0 || w[0] >= 32 || w[1] >= 32 || lastPaint === y * 32 + x) return;
  lastPaint = y * 32 + x;
  sim.cmd(CMD.FLOOR, x, y, S.tool.floor);
}
view.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId);
  if (p) { p.x = e.clientX; p.y = e.clientY; }
  S.hover = world(e);
  if (ptrs.size >= 2 && pinch) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    renderer.zoomBy(d / pinch.d); renderer.panBy(mx - pinch.mx, my - pinch.my);
    pinch = { d, mx, my };
    return;
  }
  if (!drag || !p) return;
  if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
  if (drag.mode === 'wall') drag.b = snapEnd(drag.a, S.hover);
  else if (drag.mode === 'paint') paint(S.hover);
  else if (drag.moved) { renderer.panBy(e.clientX - drag.x, e.clientY - drag.y); }
  drag.x = e.clientX; drag.y = e.clientY;
});
function endPtr(e) {
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) pinch = null;
  if (!drag || ptrs.size > 0) { if (ptrs.size === 0) drag = null; return; }
  const d = drag; drag = null; lastPaint = -1;
  if (e.type === 'pointercancel') return;
  if (d.mode === 'wall') {
    const val = S.tool.kind === 'erase' ? 0 : 1;
    for (const ed of wallEdges(d.a, d.b)) sim.cmd(CMD.EDGE, ed.x, ed.y, ed.horiz * 10 + val);
  } else if (!d.moved && d.mode === 'pan' && d.button === 0) { S.hover = world(e); onClick(e.clientX, e.clientY, 0); }
  else if (!d.moved && d.button === 2 && S.mode === 'build') app.setTool('none');
}
view.addEventListener('pointerup', endPtr);
view.addEventListener('pointercancel', endPtr);
view.addEventListener('wheel', (e) => { e.preventDefault(); renderer.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1); }, { passive: false });

const keys = new Set();
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input,textarea')) return;
  audio.ensure();
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); return app.saveNow(true); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  keys.add(k);
  switch (k) {
    case ' ': e.preventDefault(); S.speed = S.speed ? 0 : S.lastSpeed || 1; if (S.speed) S.lastSpeed = S.speed; else S.lastSpeed = S.lastSpeed || 1; break;
    case '1': S.speed = 1; S.lastSpeed = 1; break;
    case '2': S.speed = 2; S.lastSpeed = 2; break;
    case '3': S.speed = 3; S.lastSpeed = 3; break;
    case 'tab': e.preventDefault(); app.select((S.sel + (e.shiftKey ? app.snap.n - 1 : 1)) % app.snap.n); break;
    case 'f': app.focus(); break;
    case 'q': renderer.rotate(-1); break;
    case 'e': renderer.rotate(1); break;
    case '+': case '=': renderer.zoomBy(1.15); break;
    case '-': case '_': renderer.zoomBy(1 / 1.15); break;
    case 'h': app.cycleWalls(); break;
    case 'b': app.setMode(S.mode === 'build' ? 'live' : 'build'); break;
    case 'r': if (S.mode === 'build') { S.tool.rot = (S.tool.rot + 1) % 4; } break;
    case 'i': app.toggleDetail(); break;
    case 'm': app.toggleAmbient(); break;
    case '?': ui.showHelp(); break;
    case 'escape':
      if (!document.getElementById('modal').hidden) ui.closeModal();
      else if (!document.getElementById('menu').hidden) ui.closeMenu();
      else if (S.mode === 'build' && S.tool.kind !== 'none') app.setTool('none');
      else if (S.mode === 'build') app.setMode('live');
      else sim.cmd(CMD.CANCEL, S.sel);
      break;
    default:
  }
});
function keyPan(dt) {
  const v = 520 * dt / 1000;
  let dx = 0, dy = 0;
  if (keys.has('a') || keys.has('arrowleft')) dx += v;
  if (keys.has('d') || keys.has('arrowright')) dx -= v;
  if (keys.has('w') || keys.has('arrowup')) dy += v;
  if (keys.has('s') || keys.has('arrowdown')) dy -= v;
  if (dx || dy) renderer.panBy(dx, dy);
}

// ---------- main loop ----------
const nightFactor = (m) => (m < 300 ? 1 : m < 420 ? 1 - (m - 300) / 120 : m < 1140 ? 0 : m < 1260 ? (m - 1140) / 120 : 1);
let acc = 0, last = performance.now(), lastUi = 0, alpha = 1, perf = { ticks: 0, ms: 0 };
function frameObj() {
  return { layout: app.layout, snap: app.snap, prev: app.prev, alpha, sel: S.sel, hover: S.hover, tool: toolOverlay(), speech: app.speech, t: S.t, night: nightFactor(app.snap.minute), defs };
}
function frame(now) {
  const dt = Math.min(250, now - last);
  last = now; S.t = now;
  keyPan(dt);
  const mult = SPEED[S.speed];
  acc += dt * mult;
  let n = Math.floor(acc / STEP);
  acc -= n * STEP;
  if (n > 0) {
    const t0 = performance.now();
    let ran = 0;
    while (n > 1 && performance.now() - t0 < 10) { sim.tick(); n--; ran++; }
    if (n > 1) acc = 0; // fell behind: drop the backlog instead of spiraling
    app.prev = mult <= 3 ? sim.snapshot() : null;
    sim.tick(); ran++;
    perf.ticks += ran; perf.ms += performance.now() - t0;
  }
  alpha = mult === 0 || mult > 3 ? 1 : Math.min(1, acc / STEP);
  if (mult === 0) app.prev = null;
  app.snap = sim.snapshot();
  if (app.snap.layoutVer !== app.layout.ver) { refreshLayout(); }
  handleEvents(sim.events());
  nightTick(app.snap.minute);
  renderer.render(frameObj());
  if (now - lastUi > 100) { lastUi = now; ui.update(app.snap); }
  requestAnimationFrame(frame);
}
let lastNight = null;
function nightTick(m) { const n = nightFactor(m) > .5; if (n !== lastNight) { lastNight = n; audio.setNight(n); } }
function onResize() { renderer.resize(); }
addEventListener('resize', onResize);
onResize();
setInterval(() => app.saveNow(false), 60000);
document.addEventListener('visibilitychange', () => { if (document.hidden) app.saveNow(false); });
requestAnimationFrame(frame);
window.__hearth = { app, sim, perf, defs };
