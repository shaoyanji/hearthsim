// DOM UI: top bar, Sim cards, detail panel, action queue, build catalog, menus.
import { NEEDS, ACT } from './sim.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SOCIAL = ['Chat', 'Joke', 'Flirt', 'Hug', 'Argue'];
const NEED_LABEL = ['Hunger', 'Energy', 'Bladder', 'Hygiene', 'Fun', 'Social', 'Comfort', 'Room'];
const SPEEDS = [['0', 'Pause', 'Space'], ['1', '1x', '1'], ['2', '3x', '2'], ['3', 'Ultra', '3']];
const TOOLS = [['place', 'Buy'], ['sell', 'Sell'], ['wall', 'Wall'], ['door', 'Door'], ['window', 'Window'], ['erase', 'Erase wall'], ['floor', 'Floor']];
const TOOL_HINT = {
  none: 'Pick a tool. Drag with right mouse, or two fingers, to pan.',
  place: 'Click a tile to place. R rotates. Esc stops.',
  sell: 'Click an object to sell it for half its price.',
  wall: 'Drag between grid corners to build walls.',
  door: 'Click a wall edge to add a door.',
  window: 'Click a wall edge to add a window.',
  erase: 'Drag along walls to remove them.',
  floor: 'Click or drag to paint floor tiles.',
};
export const moodColor = (m) => `hsl(${Math.round(m * 1.2)} 70% 50%)`;
export const moodWord = (m) => (m >= 80 ? 'Ecstatic' : m >= 60 ? 'Happy' : m >= 40 ? 'Okay' : m >= 20 ? 'Unhappy' : 'Miserable');
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const pips = (n, cls) => `<span class="pips">${Array.from({ length: 10 }, (_, i) => `<s class="${i < n ? cls : ''}"></s>`).join('')}</span>`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function createUI(app, root) {
  const { defs } = app;
  const ui = {};
  root.append(
    Object.assign(el('div', 'panel'), { id: 'top' }), Object.assign(el('div'), { id: 'feed' }),
    Object.assign(el('div', 'panel'), { id: 'sims' }), Object.assign(el('div', 'panel'), { id: 'detail' }),
    Object.assign(el('div', 'panel'), { id: 'queue' }), Object.assign(el('div', 'panel'), { id: 'build', hidden: true }),
    Object.assign(el('div', 'panel'), { id: 'menu', hidden: true }), Object.assign(el('div', 'modal'), { id: 'modal', hidden: true }),
  );
  const $ = (id) => root.querySelector('#' + id);
  const set = (e, k, v) => { if (e['_' + k] !== v) { e['_' + k] = v; if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v; else e.style[k] = v; } };

  // ----- top bar -----
  $('top').innerHTML = `<span id="clock"></span><span id="funds"></span>
    <span id="speed">${SPEEDS.map(([s, n, k]) => `<button data-s="${s}" title="${n} (${k})">${n}</button>`).join('')}</span>
    <span class="sp"></span><button id="modebtn" title="Build / buy mode (B)">Build</button><button id="infobtn" title="Sim details (I)">Info</button><button id="menubtn" title="Menu">Menu</button>`;
  $('top').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.s != null) app.setSpeed(+b.dataset.s);
    else if (b.id === 'modebtn') app.setMode(app.state.mode === 'build' ? 'live' : 'build');
    else if (b.id === 'menubtn') ui.showMenu();
    else if (b.id === 'infobtn') app.toggleDetail();
  };

  // ----- sim cards -----
  const simsEl = $('sims');
  const portraits = [];
  function buildCards() {
    simsEl.innerHTML = '';
    app.layout.sims.forEach((m, i) => {
      const c = el('div', 'card', `<canvas width="88" height="88"></canvas><div class="meta"><b>${esc(m.name)}</b><span class="st"></span>
        <div class="mini">${NEEDS.map((n, k) => `<span title="${NEED_LABEL[k]}"><i></i></span>`).join('')}</div></div><div class="mood"></div>`);
      c.dataset.i = i;
      simsEl.append(c);
      portraits[i] = { cv: c.querySelector('canvas'), mood: -1 };
    });
  }
  simsEl.onclick = (e) => { const c = e.target.closest('.card'); if (c) app.select(+c.dataset.i, e.detail > 1); };

  const interName = (defI, inter) => defs.objects[defI]?.interactions[inter]?.name || '...';
  function actionName(a) {
    if (a.k === 1) { const o = app.layout.objects.find((q) => q.id === a.a); return o ? interName(o.def, a.b) : '?'; }
    if (a.k === 2) return `${SOCIAL[a.b] || 'Talk'} with ${app.layout.sims[a.a]?.name}`;
    if (a.k === 3) return 'Walk here';
    return a.k === 4 ? 'Go to work' : 'Collapse';
  }
  function status(s) {
    switch (s.act) {
      case ACT.AWAY: return `At work, back in ${Math.ceil(s.awayMin / 60)}h`;
      case ACT.ACT: return interName(s.def, s.inter);
      case ACT.SOCIAL: return `Talking to ${app.layout.sims[s.partner]?.name || '...'}`;
      case ACT.PASSOUT: return 'Collapsed from exhaustion';
      case ACT.WALK: return s.def >= 0 ? `Going to ${interName(s.def, s.inter).toLowerCase()}` : 'Walking';
      default: return 'Idle';
    }
  }

  // ----- detail panel -----
  const det = $('detail');
  let detKey = '', memTimer = 0, memories = null;
  function updateDetail(snap) {
    const i = app.state.sel, s = snap.sims[i], m = app.layout.sims[i];
    if (!s || app.state.showDetail === false) { det.hidden = true; return; }
    det.hidden = false;
    const key = `${i}|${app.layout.ver}`;
    if (key !== detKey) {
      detKey = key;
      const job = m.job ? `${esc(m.title)} at ${esc(m.job)}` : 'Freelancer (no job)';
      det.innerHTML = `<h3>${esc(m.name)}</h3><div style="opacity:.75">${m.traits.map((t) => defs.traits.find((x) => x.id === t)?.name || t).join(' · ')}<br>${job}</div>
        <div class="row"><label>Mood</label><div class="bar"><i id="d-mood"></i></div><span class="v" id="d-moodv"></span></div>
        <h4>Needs</h4>${NEEDS.map((n, k) => `<div class="row"><label>${NEED_LABEL[k]}</label><div class="bar"><i id="d-n${k}"></i></div><span class="v" id="d-nv${k}"></span></div>`).join('')}
        <h4>Moodlets</h4><div id="d-buffs"></div>
        <h4>Skills</h4>${defs.skills.map((n, k) => `<div class="row"><label style="text-transform:capitalize">${n}</label><div class="bar"><i id="d-s${k}" style="background:#6fa8ff"></i></div><span class="v" id="d-sv${k}"></span></div>`).join('')}
        <h4>Relationships</h4><div id="d-rel"></div><h4>Memories</h4><div id="d-mem" style="opacity:.85"></div>`;
      memories = null; memTimer = 0;
    }
    const q = (id) => det.querySelector('#' + id);
    set(q('d-mood'), 'width', s.mood + '%'); set(q('d-mood'), 'background', moodColor(s.mood)); set(q('d-moodv'), 'text', `${s.mood}`);
    s.needs.forEach((v, k) => { set(q('d-n' + k), 'width', v + '%'); set(q('d-n' + k), 'background', moodColor(v)); set(q('d-nv' + k), 'text', Math.round(v)); });
    set(q('d-buffs'), 'html', s.buffs.length ? s.buffs.map((b) => { const bd = defs.buffs[b.id]; return `<span class="chip ${bd.mood < 0 ? 'bad' : 'good'}" title="${b.min} min left">${esc(bd.name)} ${bd.mood > 0 ? '+' : ''}${bd.mood}</span>`; }).join('') : '<span style="opacity:.5">None</span>');
    s.lv.slice(0, defs.skills.length).forEach((l, k) => { set(q('d-s' + k), 'width', (l >= 10 ? 100 : s.pct[k]) + '%'); set(q('d-sv' + k), 'text', 'L' + l); });
    const n = snap.n;
    set(q('d-rel'), 'html', snap.sims.map((o, j) => {
      if (j === i) return '';
      const r = snap.rel[Math.min(i, j) * n + Math.max(i, j)] || { fr: 0, ro: 0 };
      const bar = (v, col) => `<div class="bar rel"><i style="left:${v < 0 ? 50 + v / 2 : 50}%;width:${Math.abs(v) / 2}%;background:${col}"></i></div>`;
      return `<div class="row"><label>${esc(app.layout.sims[j].name)}</label>${bar(r.fr, r.fr < 0 ? '#e0605a' : '#6fa8ff')}<span class="v" title="friendship">${r.fr}</span></div>
        <div class="row"><label style="opacity:.6">romance</label>${bar(r.ro, '#e07aa8')}<span class="v">${r.ro}</span></div>`;
    }).join(''));
    if (app.state.t - memTimer > 3000) { memTimer = app.state.t; memories = app.sim.memories(); }
    if (memories) {
      const KIND = ['chatted', 'joked', 'flirted', 'hugged', 'argued', 'called'];
      const TOPIC = ['the weather', 'work', 'food', 'hobbies', 'gossip', 'dreams'];
      const mine = memories.memories.filter((x) => x[1] === i || x[2] === i).slice(0, 5);
      set(q('d-mem'), 'html', mine.length ? mine.map((x) => {
        const other = app.layout.sims[x[1] === i ? x[2] : x[1]].name, d = Math.floor((x[0] / 5 + 420) / 1440);
        return `<div>Day ${d + 1}: ${KIND[x[3]]} with ${esc(other)}${x[3] === 0 ? ' about ' + TOPIC[x[4]] : ''} (${x[5] > 0 ? '+' : ''}${x[5]})</div>`;
      }).join('') : 'Nothing memorable yet.');
    }
  }

  // ----- queue strip -----
  const qEl = $('queue');
  let qKey = '';
  function updateQueue(snap) {
    const s = snap.sims[app.state.sel];
    if (!s) return;
    const cur = s.act === ACT.ACT || s.act === ACT.WALK || s.act === ACT.SOCIAL || s.act === ACT.PASSOUT;
    const key = `${app.state.sel}|${s.queue.map((a) => a.k + ':' + a.a + ':' + a.b).join(',')}|${status(s)}|${s.act === ACT.AWAY}|${app.autonomy}`;
    if (key !== qKey) {
      qKey = key;
      qEl.innerHTML = `<div class="cur"><b>${esc(app.layout.sims[app.state.sel].name)}</b><small>${esc(status(s))}${app.snap.autonomy ? '' : ' (free will off)'}</small><div class="pb"><i></i></div></div>`
        + (cur && s.act !== ACT.PASSOUT ? '<button data-c="cur" title="Cancel current action (Esc)">Cancel</button>' : '')
        + s.queue.map((a, k) => { const n = actionName(a); return `<div class="qchip k${a.k}" data-q="${k}" title="${esc(n)} (click to cancel)">${esc(n.slice(0, 2))}</div>`; }).join('')
        + (s.queue.length ? '<button data-c="clear" title="Clear queue">Clear</button>' : '');
    }
    const pb = qEl.querySelector('.pb i');
    if (pb) set(pb, 'width', (s.act === ACT.ACT || s.act === ACT.SOCIAL ? s.prog * 100 : 0) + '%');
  }
  qEl.onclick = (e) => {
    const sim = app.state.sel;
    const c = e.target.closest('.qchip');
    if (c) return app.sim.cmd(5, sim, +c.dataset.q);
    const b = e.target.closest('button');
    if (b?.dataset.c === 'cur') app.sim.cmd(4, sim);
    if (b?.dataset.c === 'clear') app.sim.cmd(6, sim);
  };

  // ----- build panel -----
  const bEl = $('build');
  let bKey = '';
  const cats = [...new Set(defs.objects.map((o) => o.category || 'Other'))];
  function refreshBuild(force) {
    const t = app.state.tool, funds = app.snap?.funds ?? 0;
    const key = `${t.kind}|${t.di}|${t.floor}|${t.cat}|${funds >= 0}|${defs.objects.map((o) => (o.price <= funds ? 1 : 0)).join('')}`;
    if (key === bKey && !force) return;
    bKey = key;
    let body = '';
    if (t.kind === 'place' || t.kind === 'none') {
      body = `<div class="cats">${['All', ...cats].map((c) => `<button data-cat="${c}" class="${(t.cat || 'All') === c ? 'on' : ''}">${c}</button>`).join('')}</div><div id="catalog"></div>`;
    } else if (t.kind === 'floor') {
      body = `<div class="cats">${defs.floors.map((f, i) => `<div class="swatch ${t.floor === i ? 'sel' : ''}" data-f="${i}" style="background:${f.color}">${f.name} §${f.price}</div>`).join('')}</div>`;
    } else if (['wall', 'door', 'window'].includes(t.kind)) {
      body = `<div style="opacity:.8">${t.kind[0].toUpperCase() + t.kind.slice(1)}: §${defs.build[t.kind]} each</div>`;
    }
    bEl.innerHTML = `<div class="tools">${TOOLS.map(([k, n]) => `<button data-t="${k}" class="${t.kind === k ? 'on' : ''}">${n}</button>`).join('')}
      <span style="margin-left:auto;color:#7be08b;font-weight:600">§${funds}</span></div><div style="font-size:12px;opacity:.75">${TOOL_HINT[t.kind] || TOOL_HINT.none}</div>${body}`;
    const cat = bEl.querySelector('#catalog');
    if (cat) {
      defs.objects.forEach((o, i) => {
        if (t.cat && t.cat !== 'All' && (o.category || 'Other') !== t.cat) return;
        const it = el('div', `item ${t.kind === 'place' && t.di === i ? 'sel' : ''} ${o.price > funds ? 'poor' : ''}`,
          `<canvas width="128" height="128"></canvas><div><b>${esc(o.name)}</b></div><div style="color:#7be08b">§${o.price}</div>
          <div class="r" title="Comfort ${o.comfort}/10">C ${pips(o.comfort, 'f')}</div><div class="r" title="Fun ${o.fun}/10">F ${pips(o.fun, 'g')}</div>`);
        it.dataset.i = i;
        cat.append(it);
        app.renderer.drawIcon(it.querySelector('canvas'), i);
      });
    }
  }
  bEl.onclick = (e) => {
    const t = app.state.tool, b = e.target.closest('button,.item,.swatch'); if (!b) return;
    if (b.dataset.t) app.setTool(b.dataset.t);
    else if (b.dataset.cat) { t.cat = b.dataset.cat; refreshBuild(true); }
    else if (b.dataset.f != null) { t.floor = +b.dataset.f; refreshBuild(true); }
    else if (b.dataset.i != null) { t.di = +b.dataset.i; app.setTool('place'); }
  };

  // ----- context menu -----
  const menu = $('menu');
  ui.closeMenu = () => { menu.hidden = true; };
  ui.menuAt = (x, y, title, items) => {
    menu.innerHTML = `<h5>${esc(title)}</h5>`;
    for (const it of items) {
      const b = el('button', '', `<span>${esc(it.label)}</span><small>${esc(it.sub || '')}</small>`);
      b.disabled = !!it.disabled; b.title = it.tip || '';
      b.onclick = () => { ui.closeMenu(); it.run(); };
      menu.append(b);
    }
    menu.hidden = false;
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + 'px';
  };

  // ----- modals -----
  const modal = $('modal');
  const showModal = (html, wire) => { modal.innerHTML = `<div>${html}</div>`; modal.hidden = false; wire?.(modal.firstChild); };
  ui.closeModal = () => { modal.hidden = true; };
  modal.onclick = (e) => { if (e.target === modal) ui.closeModal(); };
  ui.showMenu = () => {
    const st = app.state;
    showModal(`<h3>Hearthsim</h3><div class="grid">
      <button data-a="save">Save now</button><button data-a="export">Export save file</button>
      <button data-a="import">Import save file</button><button data-a="new">New game</button>
      <button data-a="auto" class="${app.snap.autonomy ? 'on' : ''}">Free will: ${app.snap.autonomy ? 'on' : 'off'}</button>
      <button data-a="amb" class="${st.ambient ? 'on' : ''}">Ambient sound: ${st.ambient ? 'on' : 'off'}</button>
      <button data-a="walls">Walls: ${['down', 'half', 'full'][app.renderer.cam.walls]}</button><button data-a="detail">Detail panel: ${st.showDetail === false ? 'hidden' : 'shown'}</button>
      <button data-a="mod">Load mod (defs.json)</button><button data-a="resetmod">Reset mod</button>
      <button data-a="help">Keyboard help</button><button data-a="close">Close</button></div>
      <p style="opacity:.7;font-size:12px">Renderer: ${app.renderer.kind === 'webgpu' ? 'WebGPU' : 'Canvas2D fallback'}. Autosaves every 60 seconds to this browser. Last save: ${st.lastSave ? new Date(st.lastSave).toLocaleTimeString() : 'none yet'}.</p>`, (m) => {
      m.onclick = async (e) => {
        const a = e.target.closest('button')?.dataset.a; if (!a) return;
        ui.closeModal();
        if (a === 'save') app.saveNow(true); else if (a === 'export') app.exportSave(); else if (a === 'import') app.importSave();
        else if (a === 'new') ui.confirm('Start a new game? Unsaved progress is lost (autosave is replaced).', () => app.newGame());
        else if (a === 'auto') app.sim.cmd(11, app.snap.autonomy ? 0 : 1);
        else if (a === 'amb') app.toggleAmbient(); else if (a === 'walls') app.cycleWalls(); else if (a === 'detail') app.toggleDetail();
        else if (a === 'mod') app.loadMod(); else if (a === 'resetmod') app.resetMod(); else if (a === 'help') ui.showHelp();
      };
    });
  };
  ui.confirm = (text, yes) => showModal(`<h3>Confirm</h3><p>${esc(text)}</p><div class="grid"><button data-y>Yes</button><button data-n>Cancel</button></div>`, (m) => {
    m.onclick = (e) => { if (e.target.dataset.y != null) { ui.closeModal(); yes(); } else if (e.target.dataset.n != null) ui.closeModal(); };
  });
  ui.showHelp = () => showModal(`<h3>Keyboard &amp; touch</h3><table class="help">
    <tr><td><kbd>Space</kbd></td><td>Pause / resume</td></tr><tr><td><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></td><td>1x, 3x, Ultra</td></tr>
    <tr><td><kbd>Tab</kbd></td><td>Next Sim</td></tr><tr><td><kbd>F</kbd></td><td>Focus camera on Sim</td></tr>
    <tr><td><kbd>W A S D</kbd> / arrows</td><td>Pan camera</td></tr><tr><td><kbd>Q</kbd> <kbd>E</kbd></td><td>Rotate camera 90&deg;</td></tr>
    <tr><td><kbd>+</kbd> <kbd>-</kbd> / wheel</td><td>Zoom</td></tr><tr><td><kbd>H</kbd></td><td>Wall height: down / half / full</td></tr>
    <tr><td><kbd>B</kbd></td><td>Build / buy mode</td></tr><tr><td><kbd>R</kbd></td><td>Rotate object being placed</td></tr>
    <tr><td><kbd>Esc</kbd></td><td>Cancel tool, menu, or current action</td></tr><tr><td><kbd>I</kbd></td><td>Toggle detail panel</td></tr>
    <tr><td><kbd>M</kbd></td><td>Ambient sound</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>Save now</td></tr>
    <tr><td>Click object</td><td>Choose an action for the selected Sim</td></tr><tr><td>Click another Sim</td><td>Select or talk to them</td></tr>
    <tr><td>Click ground</td><td>Walk there</td></tr><tr><td>Touch</td><td>Tap = click, drag = pan, pinch = zoom</td></tr></table>
    <p><button onclick="this.closest('.modal').hidden=true">Close</button></p>`);

  ui.toast = (text) => {
    const feed = $('feed');
    if (feed.lastChild && feed.lastChild.textContent === text) return;
    const d = el('div', '', esc(text));
    feed.append(d);
    setTimeout(() => d.remove(), 7000);
    while (feed.children.length > 5) feed.firstChild.remove();
  };

  // ----- per-frame refresh (throttled by caller) -----
  ui.rebuild = () => { buildCards(); detKey = ''; qKey = ''; bKey = ''; refreshBuild(true); };
  ui.refreshBuild = refreshBuild;
  ui.update = (snap) => {
    const dow = DAYS[snap.day % 7], h = Math.floor(snap.minute / 60), m = snap.minute % 60;
    set($('clock'), 'text', `${dow} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} · Day ${snap.day + 1}`);
    set($('funds'), 'text', `§${snap.funds}`); set($('funds'), 'color', snap.funds < 0 ? '#ff7b7b' : '#7be08b');
    root.querySelectorAll('#speed button').forEach((b) => b.classList.toggle('on', +b.dataset.s === app.state.speed));
    set($('modebtn'), 'text', app.state.mode === 'build' ? 'Live' : 'Build');
    bEl.hidden = app.state.mode !== 'build';
    if (!bEl.hidden) refreshBuild();
    simsEl.querySelectorAll('.card').forEach((c, i) => {
      const s = snap.sims[i], p = portraits[i];
      c.classList.toggle('sel', i === app.state.sel);
      set(c, '--mc', moodColor(s.mood)); c.style.setProperty('--mc', moodColor(s.mood));
      set(c.querySelector('.st'), 'text', status(s));
      set(c.querySelector('.mood'), 'text', s.mood); set(c.querySelector('.mood'), 'color', moodColor(s.mood));
      c.querySelectorAll('.mini i').forEach((b, k) => { set(b, 'height', s.needs[k] + '%'); set(b, 'background', moodColor(s.needs[k])); });
      if (Math.abs(p.mood - s.mood) > 8) { p.mood = s.mood; app.renderer.portrait(p.cv, app.layout.sims[i].name, app.layout.sims[i].color, s.mood); }
    });
    updateDetail(snap); updateQueue(snap);
  };
  ui.TOOL_HINT = TOOL_HINT;
  ui.SOCIAL = SOCIAL;
  ui.interName = interName;
  return ui;
}
