// Canvas2D isometric renderer. All art is procedural; no image assets.
import { ACT } from './sim.js';

export const N = 32;
const TW = 64, TH = 32, ZH = 34;
export const DIRS = [[0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1]];
export const FRONT = [[0, 1], [-1, 0], [0, -1], [1, 0]];
export const HEIGHT = { fridge: 1.7, stove: .9, sink: .9, bookshelf: 1.6, plant: 1, lamp: 1.7, sofa: .9, tv: 1.1, armchair: .9, chess: .7,
  phone: .6, computer: 1.1, easel: 1.5, mirror: 1.7, stereo: .9, workbench: .9, bed: .6, bathtub: .6, shower: 1.9, toilet: .8 };
export const NEED_WORDS = ['Hungry', 'Sleepy', 'Need WC', 'Smelly', 'Bored', 'Lonely', 'Achy', 'Gloomy'];
export const SIT_ANIMS = { sit: 1, chess: 1, computer: 1, toilet: 1 };
export const STOOL = { chess: 1, computer: 1 };
const shadeCache = new Map();
function shade(hex, f) {
  const k = hex + f;
  let v = shadeCache.get(k);
  if (!v) {
    const n = parseInt(hex.slice(1), 16);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((x) => Math.max(0, Math.min(255, Math.round(f >= 1 ? x + (255 - x) * (f - 1) : x * f))));
    v = `rgb(${c[0]},${c[1]},${c[2]})`;
    shadeCache.set(k, v);
  }
  return v;
}
export function hash(s) { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }

// ---- object shapes, drawn in object-local coordinates: u across, v from back(0) to front(1) ----
export function drawShape(prm, shape, col, rect, front, st = {}) {
  const [x0, y0, x1, y1] = rect, w = x1 - x0, h = y1 - y0, [fx, fy] = front;
  const map = (u, v) => fy === 1 ? [x0 + u * w, y0 + v * h] : fy === -1 ? [x0 + u * w, y1 - v * h] : fx === 1 ? [x0 + v * w, y0 + u * h] : [x1 - v * w, y0 + u * h];
  const L = (u0, u1, v0, v1, z0, z1, c, a = 1) => {
    const p = map(u0, v0), q = map(u1, v1);
    prm.box(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]), z0, z1, c, a);
  };
  const C = (u, v, z, r, c, a = 1) => { const p = map(u, v); prm.circle(p[0], p[1], z, r, c, a); };
  const t = st.t || 0;
  switch (shape) {
    case 'fridge': L(.05, .95, .05, .95, 0, 1.7, col); L(.1, .2, .92, 1, .9, 1.4, '#7c8791'); L(.05, .95, .93, 1, 1.12, 1.15, '#8a949c'); break;
    case 'stove': L(.02, .98, .02, .98, 0, .9, col); [[.3, .3], [.7, .3], [.3, .7], [.7, .7]].forEach(([u, v], i) => C(u, v, .92, .09, st.use && i % 2 ? '#e8532f' : '#20252a')); L(.1, .9, .0, .12, .9, 1.25, '#3b434a'); break;
    case 'sink': L(.02, .98, .02, .98, 0, .85, '#c9b79c'); L(.2, .8, .25, .85, .85, .87, '#8fb8d0'); L(.4, .5, .05, .15, .87, 1.15, '#a8b0b8'); break;
    case 'bookshelf': L(.02, .98, .1, .9, 0, 1.6, col); ['#c0504d', '#4f81bd', '#9bbb59', '#f2c14e', '#8064a2'].forEach((c, i) => L(.08 + i * .17, .2 + i * .17, .8, .93, .3 + (i % 2) * .5, 1.2 + (i % 3) * .1, c)); break;
    case 'plant': L(.3, .7, .3, .7, 0, .35, '#a3633a'); C(.5, .5, .7, .24, '#3c8d4a'); C(.4, .55, .95, .16, '#4fa65a'); C(.6, .45, .9, .14, '#2f7a3c'); break;
    case 'lamp': L(.42, .58, .42, .58, 0, 1.4, '#5a4a3a'); C(.5, .5, 1.5, .17, st.night ? '#fff0a8' : '#e8d58a'); break;
    case 'sofa': L(0, 1, .2, 1, 0, .45, col); L(0, 1, 0, .28, .3, .95, shade(col, .9)); L(0, .1, .2, 1, .3, .7, shade(col, .85)); L(.9, 1, .2, 1, .3, .7, shade(col, .85)); break;
    case 'armchair': L(.05, .95, .25, 1, 0, .45, col); L(.05, .95, 0, .3, .3, .95, shade(col, .9)); L(.02, .15, .25, 1, .3, .7, shade(col, .85)); L(.85, .98, .25, 1, .3, .7, shade(col, .85)); break;
    case 'tv': L(.1, .9, .1, .4, 0, .5, '#4a4038'); L(.05, .95, .12, .3, .5, 1.3, '#15191e'); L(.1, .9, .27, .31, .58, 1.22, st.use ? (Math.floor(t / 200) % 2 ? '#6fa8ff' : '#9fe0ff') : '#26303a'); break;
    case 'chess': L(.1, .9, .1, .9, 0, .55, '#7a5a38'); L(.1, .9, .1, .9, .55, .58, '#e8dcc0'); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) L(.1 + i * .2, .3 + i * .2, .1 + j * .2, .3 + j * .2, .58, .6, '#4a3a2a'); C(.4, .45, .75, .06, '#222'); C(.6, .6, .75, .06, '#fff'); break;
    case 'phone': L(.25, .75, .25, .75, 0, .5, '#8a6b3e'); L(.35, .65, .35, .65, .5, .6, col); C(.5, .5, .65, .05, '#555'); break;
    case 'computer': L(.05, .95, .1, .95, 0, .6, '#8a6b3e'); L(.2, .8, .1, .25, .6, 1.15, '#20252a'); L(.24, .76, .24, .26, .66, 1.1, st.use ? '#8fd6ff' : '#394650'); L(.25, .75, .55, .8, .6, .65, '#cfd6dc'); break;
    case 'easel': L(.1, .2, .3, .4, 0, 1.4, '#9a7b4f'); L(.8, .9, .3, .4, 0, 1.4, '#9a7b4f'); L(.15, .85, .25, .35, .55, 1.35, '#f4efe2'); L(.3, .55, .22, .26, .8, 1.05, '#d9534f'); L(.5, .7, .22, .26, .9, 1.2, '#4f81bd'); break;
    case 'mirror': L(.1, .9, .4, .55, 0, 1.7, '#8a6b3e'); L(.18, .82, .3, .4, .15, 1.6, '#bfe3f0'); break;
    case 'stereo': L(.05, .95, .2, .9, 0, .9, col); C(.28, .88, .45, .17, '#222'); C(.72, .88, .45, .17, '#222'); C(.28, .88, .45, st.use ? .1 + (Math.floor(t / 120) % 2) * .03 : .07, '#6c747c'); C(.72, .88, .45, .07, '#6c747c'); break;
    case 'workbench': L(.02, .98, .1, .95, .5, .6, '#a07840'); L(.05, .15, .15, .25, 0, .5, '#6b4f2c'); L(.85, .95, .15, .25, 0, .5, '#6b4f2c'); L(.05, .15, .8, .9, 0, .5, '#6b4f2c'); L(.85, .95, .8, .9, 0, .5, '#6b4f2c'); L(.3, .5, .4, .6, .6, .75, '#c8453a'); L(.6, .85, .5, .6, .6, .66, '#777'); break;
    case 'bed': L(.04, .96, .0, 1, 0, .35, '#6b4f2c'); L(.08, .92, .02, .98, .35, .5, '#f3f0ea'); L(.08, .92, .35, .98, .5, .6, col); L(.12, .88, .06, .3, .5, .6, '#fff'); break;
    case 'bathtub': L(.02, .98, .05, .95, 0, .6, '#e9eef2'); L(.12, .88, .18, .82, .58, .6, '#8fc9e8'); L(.9, .98, .3, .45, .6, .8, '#9aa'); break;
    case 'shower': L(.05, .95, .05, .95, 0, .1, '#cfe0ea'); L(.05, .95, .05, .95, .1, 1.9, '#bfe3f0', .3); L(.4, .6, .0, .1, 1.5, 1.9, '#9aa'); break;
    case 'toilet': L(.2, .8, .0, .35, .0, .85, '#f2f2f2'); L(.22, .78, .3, .85, 0, .45, '#fafafa'); L(.28, .72, .38, .8, .45, .47, '#cfd8dc'); break;
    default: L(.05, .95, .05, .95, 0, 1, col || '#ccc');
  }
}


export function bubble(c, x, y, text, kind, z) {
  const fs = Math.max(10, 11 * Math.min(1.4, z));
  c.font = `${fs}px system-ui, sans-serif`;
  const tw = c.measureText(text).width + 12, bh = fs + 8, bx = x - tw / 2, by = y - bh - 10;
  c.fillStyle = 'rgba(255,255,255,.95)'; c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1;
  c.beginPath(); c.roundRect(bx, by, tw, bh, kind === 'thought' ? bh / 2 : 5); c.fill(); c.stroke();
  if (kind === 'thought') { c.beginPath(); c.arc(x, y - 6, 3, 0, 7); c.arc(x + 4, y - 1, 1.8, 0, 7); c.fill(); }
  else { c.beginPath(); c.moveTo(x - 4, by + bh - .5); c.lineTo(x, y - 3); c.lineTo(x + 4, by + bh - .5); c.fill(); }
  c.fillStyle = '#222'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x, by + bh / 2 + .5);
}


export const objRect = (o, d) => { const w = o.rot % 2 ? d.h : d.w, h = o.rot % 2 ? d.w : d.h; return [o.x, o.y, o.x + w, o.y + h]; };
export const objHeight = (d) => HEIGHT[d.shape] || 1;



export const SKIN = ['#f1c9a0', '#e0ac85', '#c68b62', '#8d5a3b', '#f6d7b8'];
export const HAIR = ['#2b1d14', '#6b3f1d', '#c8a24c', '#a33a28', '#1c1c1c', '#7a7a7a'];

export function createRenderer(canvas, defs) {
  const ctx = canvas.getContext('2d');
  const cam = { x: 14, y: 14, zoom: 1, rot: 0, walls: 1 };
  let W = 1, H = 1;
  const floorColors = defs.floors.map((f) => f.color);

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth || 1; H = canvas.clientHeight || 1;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const rotP = (x, y, r = cam.rot) => { switch (r & 3) { case 0: return [x, y]; case 1: return [N - y, x]; case 2: return [N - x, N - y]; default: return [y, N - x]; } };
  const unrotP = (a, b) => { switch (cam.rot & 3) { case 0: return [a, b]; case 1: return [b, N - a]; case 2: return [N - a, N - b]; default: return [N - b, a]; } };
  const rotV = (x, y, r = cam.rot) => { switch (r & 3) { case 0: return [x, y]; case 1: return [-y, x]; case 2: return [-x, -y]; default: return [y, -x]; } };
  const projR = (a, b, z = 0) => {
    const [ca, cb] = rotP(cam.x, cam.y);
    return [(a - b - (ca - cb)) * TW / 2 * cam.zoom + W / 2, ((a + b) - (ca + cb)) * TH / 2 * cam.zoom + H / 2 - z * ZH * cam.zoom];
  };
  const proj = (x, y, z = 0) => { const [a, b] = rotP(x, y); return projR(a, b, z); };
  function screenToWorld(px, py) {
    const [ca, cb] = rotP(cam.x, cam.y);
    const u = (px - W / 2) / cam.zoom / (TW / 2) + (ca - cb), v = (py - H / 2) / cam.zoom / (TH / 2) + (ca + cb);
    return unrotP((u + v) / 2, (v - u) / 2);
  }

  // ---- primitives bound to a projection (so icons can reuse the shape code) ----
  function makePrims(c, P, R, S) {
    // P(a,b,z) -> screen in rotated space; R(x,y) -> rotated space; S = pixel scale for circles
    const poly = (pts, fill, alpha = 1, stroke) => {
      c.globalAlpha = alpha; c.fillStyle = fill; c.beginPath();
      pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
      c.closePath(); c.fill();
      if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }
      c.globalAlpha = 1;
    };
    const box = (x0, y0, x1, y1, z0, z1, col, alpha = 1) => {
      const p = R(x0, y0), q = R(x1, y1);
      const a0 = Math.min(p[0], q[0]), a1 = Math.max(p[0], q[0]), b0 = Math.min(p[1], q[1]), b1 = Math.max(p[1], q[1]);
      const ln = 'rgba(0,0,0,.22)';
      poly([P(a1, b0, z0), P(a1, b1, z0), P(a1, b1, z1), P(a1, b0, z1)], shade(col, .78), alpha, ln);
      poly([P(a0, b1, z0), P(a1, b1, z0), P(a1, b1, z1), P(a0, b1, z1)], shade(col, .62), alpha, ln);
      poly([P(a0, b0, z1), P(a1, b0, z1), P(a1, b1, z1), P(a0, b1, z1)], shade(col, 1.12), alpha, ln);
    };
    const circle = (x, y, z, r, col, alpha = 1) => {
      const [a, b] = R(x, y), [sx, sy] = P(a, b, z);
      c.globalAlpha = alpha; c.fillStyle = col; c.beginPath(); c.arc(sx, sy, Math.max(1, r * S), 0, 7); c.fill(); c.globalAlpha = 1;
    };
    return { box, circle, poly };
  }
  const prims = makePrims(ctx, projR, rotP, 1);
  Object.defineProperty(prims, 'S', { get: () => cam.zoom });
  const mainPrims = {
    box: prims.box, poly: prims.poly,
    circle: (x, y, z, r, col, alpha = 1) => {
      const [sx, sy] = proj(x, y, z);
      ctx.globalAlpha = alpha; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(sx, sy, Math.max(1, r * cam.zoom * 34), 0, 7); ctx.fill(); ctx.globalAlpha = 1;
    },
  };

  // ---- sims ----
  function drawSimAt(c, sx, sy, s, o) {
    // sx,sy: feet. s: pixel scale per height unit. o: {color,name,fv:[x,y] screen facing, pose, anim, t, moving, mood}
    const hh = hash(o.name), skin = SKIN[hh % SKIN.length], hair = HAIR[(hh >> 3) % HAIR.length];
    const ph = o.t / 110 + (hh % 7);
    const walk = o.pose === 'walk';
    const swing = walk ? Math.sin(ph) : 0;
    const bob = walk ? Math.abs(Math.sin(ph)) * .05 * s : Math.sin(o.t / 600 + hh) * .01 * s;
    const line = (x0, y0, x1, y1, w, col) => { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
    const [fx, fy] = o.fv;
    const front = fy > -0.2; // facing the camera
    const head = (hx, hy, r) => {
      c.fillStyle = skin; c.beginPath(); c.arc(hx, hy, r, 0, 7); c.fill();
      c.fillStyle = hair; c.beginPath();
      if (front) c.arc(hx, hy - r * .15, r * 1.02, Math.PI * 1.05, Math.PI * 1.95); else c.arc(hx, hy, r * 1.05, 0, 7);
      c.fill();
      if (front) { c.fillStyle = '#222'; const ex = fx * r * .45; [-.38, .38].forEach((d) => { c.beginPath(); c.arc(hx + ex + d * r, hy + r * .1 + Math.min(0, fy) * 0, Math.max(.8, r * .1), 0, 7); c.fill(); }); }
    };
    if (o.pose === 'lie') {
      const [dx, dy] = o.axis; const len = .8 * s;
      c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.ellipse(sx, sy + .1 * s, len * .8, len * .3, 0, 0, 7); c.fill();
      line(sx - dx * len * .5, sy - dy * len * .5, sx + dx * len * .25, sy + dy * len * .25, .3 * s, o.color);
      head(sx + dx * len * .62, sy + dy * len * .62 - .05 * s, .15 * s);
      return;
    }
    if (o.pose === 'bath') { c.fillStyle = 'rgba(140,200,235,.55)'; c.beginPath(); c.ellipse(sx, sy - .1 * s, .5 * s, .22 * s, 0, 0, 7); c.fill(); head(sx, sy - .5 * s, .16 * s); return; }
    c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(sx, sy, .3 * s, .13 * s, 0, 0, 7); c.fill();
    const sit = o.pose === 'sit';
    const hipY = sy - (sit ? .38 : .75) * s - bob, shY = hipY - .55 * s, headY = shY - .2 * s;
    // legs
    if (sit) { line(sx - .08 * s, hipY, sx - .08 * s + fx * .3 * s, hipY + fy * .12 * s + .1 * s, .13 * s, '#38405a'); line(sx + .08 * s, hipY, sx + .08 * s + fx * .3 * s, hipY + fy * .12 * s + .12 * s, .13 * s, '#38405a'); line(sx - .08 * s + fx * .3 * s, hipY + fy * .12 * s + .1 * s, sx - .08 * s + fx * .3 * s, sy, .1 * s, '#38405a'); line(sx + .08 * s + fx * .3 * s, hipY + fy * .12 * s + .12 * s, sx + .08 * s + fx * .3 * s, sy, .1 * s, '#38405a'); }
    else { line(sx - .08 * s, hipY, sx - .08 * s + swing * .12 * s, sy - Math.max(0, -swing) * .06 * s, .13 * s, '#38405a'); line(sx + .08 * s, hipY, sx + .08 * s - swing * .12 * s, sy - Math.max(0, swing) * .06 * s, .13 * s, '#38405a'); }
    // torso
    c.fillStyle = o.color; c.beginPath(); c.roundRect(sx - .17 * s, shY, .34 * s, hipY - shY + .05 * s, .08 * s); c.fill();
    // arms by anim
    const a = o.anim, tt = o.t / 200;
    let al = [-.2 * s, shY + .08 * s, -.22 * s + swing * .08 * s, hipY + .05 * s], ar = [.2 * s, shY + .08 * s, .22 * s - swing * .08 * s, hipY + .05 * s];
    const up = (ph2) => Math.sin(tt * ph2);
    if (a === 'eat') ar = [.2 * s, shY + .08 * s, .05 * s, headY + .12 * s + up(2) * .08 * s];
    else if (a === 'cook' || a === 'wash') { al = [-.2 * s, shY + .08 * s, -.12 * s, hipY - .05 * s + up(2) * .05 * s]; ar = [.2 * s, shY + .08 * s, .12 * s, hipY - .05 * s - up(2) * .05 * s]; }
    else if (a === 'paint') ar = [.2 * s, shY + .08 * s, .38 * s * (fx >= 0 ? 1 : -1) , shY - .1 * s + up(3) * .12 * s];
    else if (a === 'phone') ar = [.2 * s, shY + .08 * s, .1 * s, headY + .1 * s];
    else if (a === 'dance') { al = [-.2 * s, shY + .08 * s, -.35 * s, shY - .3 * s + up(5) * .15 * s]; ar = [.2 * s, shY + .08 * s, .35 * s, shY - .3 * s - up(5) * .15 * s]; }
    else if (a === 'fix') ar = [.2 * s, shY + .08 * s, .3 * s, shY + .05 * s + Math.abs(up(4)) * .25 * s];
    else if (a === 'read') { al = [-.2 * s, shY + .08 * s, -.08 * s, shY + .3 * s]; ar = [.2 * s, shY + .08 * s, .08 * s, shY + .3 * s]; c.fillStyle = '#c0504d'; c.fillRect(sx - .12 * s, shY + .24 * s, .24 * s, .16 * s); }
    else if (a === 'computer' || a === 'chess') { al = [-.2 * s, shY + .08 * s, -.1 * s, shY + .38 * s + up(6) * .02 * s]; ar = [.2 * s, shY + .08 * s, .1 * s, shY + .38 * s - up(6) * .02 * s]; }
    else if (a === 'talk') ar = [.2 * s, shY + .08 * s, .32 * s, shY - .1 * s + up(4) * .1 * s];
    else if (a === 'mirror') { al = [-.2 * s, shY + .08 * s, -.1 * s, headY + .1 * s]; ar = [.2 * s, shY + .08 * s, .1 * s, headY + .1 * s + up(3) * .05 * s]; }
    line(sx - .2 * s, shY + .08 * s, al[2] + sx, al[3], .1 * s, skin); line(sx + .2 * s, shY + .08 * s, ar[2] + sx, ar[3], .1 * s, skin);
    head(sx, headY, .17 * s);
    if (a === 'shower') { c.fillStyle = 'rgba(160,210,240,.8)'; for (let i = 0; i < 8; i++) { const k = (o.t / 90 + i * 3.1) % 10; c.fillRect(sx - .3 * s + (i % 4) * .2 * s, headY - .3 * s + k * .1 * s, 1.5, 4); } }
  }

  function simDraw(f, i, sm, prevSm) {
    const meta = f.layout.sims[i];
    let x = sm.x, y = sm.y;
    if (prevSm && f.alpha < 1 && Math.abs(prevSm.x - sm.x) < 1.5 && Math.abs(prevSm.y - sm.y) < 1.5) { x = prevSm.x + (sm.x - prevSm.x) * f.alpha; y = prevSm.y + (sm.y - prevSm.y) * f.alpha; }
    let anim = 'idle', pose = 'stand', z = 0, o = null, def = null, inter = null;
    if (sm.act === ACT.ACT && sm.def >= 0) {
      def = f.defs.objects[sm.def]; inter = def.interactions[sm.inter]; anim = inter.anim;
      o = f.layout.objects.find((q) => q.id === sm.obj);
    }
    let axis = [1, 0], fx = DIRS[sm.face][0], fy = DIRS[sm.face][1];
    if (o) {
      const r = objRect(o, def), cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2;
      if (anim === 'sleep') { pose = 'lie'; x = cx; y = cy; z = def.shape === 'sofa' ? .45 : .55; const hv = o.rot % 2 ? [1, 0] : [0, 1]; const rv = rotV(hv[0], hv[1]); axis = [rv[0] - rv[1], (rv[0] + rv[1]) / 2]; const n = Math.hypot(axis[0], axis[1]) || 1; axis = [axis[0] / n, axis[1] / n]; if (def.shape === 'bed' && ((cam.rot + o.rot) & 3) > 1) axis = [-axis[0], -axis[1]]; }
      else if (anim === 'bath') { pose = 'bath'; x = cx; y = cy; z = .45; }
      else if (anim === 'shower') { pose = 'stand'; x = cx; y = cy; }
      else if (SIT_ANIMS[anim]) {
        pose = 'sit';
        const fv = FRONT[o.rot % 4], onObj = def.shape === 'sofa' || def.shape === 'armchair' || def.shape === 'toilet';
        if (onObj) { x = cx; y = cy; z = def.shape === 'toilet' ? .2 : .25; fx = fv[0]; fy = fv[1]; } else { fx = -fv[0]; fy = -fv[1]; }
      }
      else { const dx = cx - x, dy = cy - y; if (dx || dy) { fx = Math.sign(dx); fy = Math.sign(dy); } }
    }
    if (sm.act === ACT.PASSOUT) { pose = 'lie'; anim = 'sleep'; z = .05; axis = [1, .3]; }
    else if (sm.act === ACT.SOCIAL) { anim = 'talk'; const p = f.snap.sims[sm.partner]; if (p) { const dx = p.x - x, dy = p.y - y; fx = Math.sign(dx); fy = Math.sign(dy); } }
    else if (sm.act === ACT.WALK) pose = 'walk';
    const rv = rotV(fx, fy), fvx = rv[0] - rv[1], fvy = (rv[0] + rv[1]) / 2, fn = Math.hypot(fvx, fvy) || 1;
    const [a, b] = rotP(x, y), depth = a + b + .05 + (pose === 'lie' ? .3 : 0);
    return { depth, draw: () => {
      const [sx, sy] = proj(x, y, z), s = ZH * cam.zoom * .95;
      if (STOOL[anim] && pose === 'sit') mainPrims.box(x - .2, y - .2, x + .2, y + .2, 0, .4, '#8a6b3e');
      if (f.sel === i) { ctx.strokeStyle = '#ffe66d'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(sx, proj(x, y, 0)[1], .45 * ZH * cam.zoom, .2 * ZH * cam.zoom, 0, 0, 7); ctx.stroke(); }
      drawSimAt(ctx, sx, sy, s, { color: meta.color, name: meta.name, fv: [fvx / fn, fvy / fn], pose, anim, t: f.t, axis });
      // plumbob
      const py = sy - 2.15 * s + Math.sin(f.t / 400 + i) * 3, hue = Math.round(sm.mood * 1.2), pr = .12 * s;
      ctx.save(); ctx.translate(sx, py); ctx.scale(Math.abs(Math.cos(f.t / 700 + i)) * .6 + .4, 1);
      ctx.fillStyle = `hsl(${hue} 85% 52%)`; ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.beginPath(); ctx.moveTo(0, -pr * 1.5); ctx.lineTo(pr, 0); ctx.lineTo(0, pr * 1.5); ctx.lineTo(-pr, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      sm._sx = sx; sm._sy = sy - 1.0 * s; sm._top = py;
    }, bubbles: () => {
      const sp = f.speech[i];
      if (sp && sp.until > f.t) bubble(ctx, sm._sx, sm._top - 8, sp.text, 'speech', cam.zoom);
      else if (sm.act !== ACT.AWAY) {
        let k = 0; for (let n = 1; n < 8; n++) if (sm.needs[n] < sm.needs[k]) k = n;
        if (sm.needs[k] < 22 && (f.sel === i || sm.needs[k] < 12) && sm.act !== ACT.ACT) bubble(ctx, sm._sx, sm._top - 8, NEED_WORDS[k], 'thought', cam.zoom);
        else if (anim === 'sleep') bubble(ctx, sm._sx, sm._top - 8, 'Zzz', 'thought', cam.zoom);
      }
    } };
  }

  function wallItems(f, items) {
    const hh = cam.walls === 0 ? .14 : cam.walls === 1 ? 1.05 : 2.6, wc = '#e3dccd', t = .06;
    const add = (x0, y0, x1, y1, val) => {
      const [a, b] = rotP((x0 + x1) / 2, (y0 + y1) / 2);
      items.push({ depth: a + b, draw: () => {
        const full = cam.walls === 2;
        if (val === 1) mainPrims.box(x0, y0, x1, y1, 0, hh, wc);
        else if (val === 3) { const lo = full ? .9 : Math.min(.45, hh * .45); mainPrims.box(x0, y0, x1, y1, 0, lo, wc); mainPrims.box(x0 + .02 * (y1 - y0 > .5), y0 + .02 * (x1 - x0 > .5), x1, y1, lo, hh * (full ? .78 : 1), '#a9d6ee', .4); if (full) mainPrims.box(x0, y0, x1, y1, hh * .78, hh, wc); }
        else if (val === 2) {
          const horiz = x1 - x0 > y1 - y0, p = .09;
          if (horiz) { mainPrims.box(x0, y0, x0 + p, y1, 0, hh, '#8a6b3e'); mainPrims.box(x1 - p, y0, x1, y1, 0, hh, '#8a6b3e'); if (full) mainPrims.box(x0, y0, x1, y1, hh * .85, hh, '#8a6b3e'); }
          else { mainPrims.box(x0, y0, x1, y0 + p, 0, hh, '#8a6b3e'); mainPrims.box(x0, y1 - p, x1, y1, 0, hh, '#8a6b3e'); if (full) mainPrims.box(x0, y0, x1, y1, hh * .85, hh, '#8a6b3e'); }
        }
      } });
    };
    for (let y = 0; y <= N; y++) for (let x = 0; x < N; x++) { const v = f.layout.hwall[y * N + x]; if (v) add(x - t * 0, y - t, x + 1, y + t, v); }
    for (let y = 0; y < N; y++) for (let x = 0; x <= N; x++) { const v = f.layout.vwall[y * (N + 1) + x]; if (v) add(x - t, y, x + t, y + 1, v); }
  }

  function render(f) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#1a2027'; ctx.fillRect(0, 0, W, H);
    const { layout } = f;
    // floors
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const p = [proj(x, y), proj(x + 1, y), proj(x + 1, y + 1), proj(x, y + 1)];
      if (p[2][0] < -80 || p[0][0] > W + 80 || p[2][1] < -80 || p[0][1] > H + 120) continue;
      const fl = layout.floors[y * N + x];
      ctx.fillStyle = shade(floorColors[fl] || '#4c7a4c', (x + y) % 2 ? 1 : .96);
      ctx.beginPath(); p.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.fill();
      if (fl) { ctx.strokeStyle = 'rgba(0,0,0,.08)'; ctx.stroke(); }
    }
    // curb marker
    { const p = proj(10.5, 31.5); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.font = `${Math.max(9, 10 * cam.zoom)}px system-ui`; ctx.textAlign = 'center'; ctx.fillText('street', p[0], p[1] + 16 * cam.zoom); }
    // tile overlays
    const t = f.tool || {};
    const tile = (x, y, col) => { const p = [proj(x, y), proj(x + 1, y), proj(x + 1, y + 1), proj(x, y + 1)]; ctx.fillStyle = col; ctx.beginPath(); p.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.fill(); };
    if (f.hover && t.kind !== 'wall' && t.kind !== 'door' && t.kind !== 'window' && t.kind !== 'erase') { const x = Math.floor(f.hover[0]), y = Math.floor(f.hover[1]); if (x >= 0 && y >= 0 && x < N && y < N) tile(x, y, 'rgba(255,255,255,.18)'); }
    if (t.ghost) { const d = f.defs.objects[t.ghost.di], r = objRect(t.ghost, d); for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) if (x >= 0 && y >= 0 && x < N && y < N) tile(x, y, t.ghost.ok ? 'rgba(80,220,120,.45)' : 'rgba(235,70,70,.5)'); }
    // depth-sorted items
    const items = [];
    wallItems(f, items);
    const busy = new Set(f.snap.sims.filter((s) => s.act === ACT.ACT).map((s) => s.obj));
    const night = f.night > .3;
    for (const o of layout.objects) {
      const d = f.defs.objects[o.def], r = objRect(o, d), [a, b] = rotP((r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
      items.push({ depth: a + b, draw: () => drawShape(mainPrims, d.shape, d.color || '#ccc', r, FRONT[o.rot % 4], { use: busy.has(o.id), t: f.t, night }) });
    }
    f.snap.sims.forEach((sm, i) => { if (sm.act !== ACT.AWAY) items.push(simDraw(f, i, sm, f.prev && f.prev.sims[i])); });
    items.sort((p, q) => p.depth - q.depth);
    for (const it of items) it.draw();
    if (t.ghost) { const d = f.defs.objects[t.ghost.di], r = objRect(t.ghost, d); ctx.globalAlpha = .6; drawShape(mainPrims, d.shape, d.color || '#ccc', r, FRONT[t.ghost.rot % 4], {}); ctx.globalAlpha = 1; }
    if (t.wall) { const w = t.wall, col = w.val === 0 ? 'rgba(255,120,120,.9)' : 'rgba(255,255,255,.95)'; ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath(); const a = proj(w.x0, w.y0), b = proj(w.x1, w.y1); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    if (t.edge) { const e = t.edge; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 4; ctx.beginPath(); const a = proj(e.x0, e.y0), b = proj(e.x1, e.y1); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    // night tint + lamp glow
    if (f.night > 0) {
      ctx.fillStyle = `rgba(12,20,60,${(.5 * f.night).toFixed(3)})`; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      for (const o of layout.objects) if (f.defs.objects[o.def].shape === 'lamp') {
        const [sx, sy] = proj(o.x + .5, o.y + .5, 1.5), r = 120 * cam.zoom, g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
        g.addColorStop(0, `rgba(255,220,130,${.45 * f.night})`); g.addColorStop(1, 'rgba(255,220,130,0)'); ctx.fillStyle = g; ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const it of items) if (it.bubbles) it.bubbles();
  }

  function pick(px, py, f) {
    // sims first (they sit on top), then objects by screen-space bounds, else ground.
    const sims = f.snap.sims;
    for (let i = sims.length - 1; i >= 0; i--) { const s = sims[i]; if (s.act === ACT.AWAY || s._sx === undefined) continue; if (Math.hypot(px - s._sx, py - s._sy) < 26 * Math.max(.7, cam.zoom)) return { type: 'sim', index: i }; }
    let best = null;
    for (const o of f.layout.objects) {
      const d = f.defs.objects[o.def], r = objRect(o, d), hz = objHeight(d);
      const pts = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].flatMap(([x, y]) => [proj(x, y, 0), proj(x, y, hz)]);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      if (px >= Math.min(...xs) && px <= Math.max(...xs) && py >= Math.min(...ys) && py <= Math.max(...ys)) {
        const [a, b] = rotP((r[0] + r[2]) / 2, (r[1] + r[3]) / 2);
        if (!best || a + b > best.depth) best = { type: 'obj', id: o.id, def: o.def, depth: a + b };
      }
    }
    if (best) return best;
    const [wx, wy] = screenToWorld(px, py);
    return { type: 'ground', wx, wy };
  }

  function drawIcon(cv, di) {
    const d = defs.objects[di], c = cv.getContext('2d');
    c.clearRect(0, 0, cv.width, cv.height);
    const sc = 0.62 * cv.width / (TW * Math.max(d.w, d.h) * 0.9);
    const P = (a, b, z) => [cv.width / 2 + (a - b) * TW / 2 * sc, cv.height * .62 + ((a + b) - (d.w + d.h)) * TH / 2 * sc - z * ZH * sc];
    const prm = makePrims(c, P, (x, y) => [x, y], 1);
    const pc = (x, y, z, r, col, a = 1) => { const [sx, sy] = P(x, y, z); c.globalAlpha = a; c.fillStyle = col; c.beginPath(); c.arc(sx, sy, Math.max(1, r * 34 * sc), 0, 7); c.fill(); c.globalAlpha = 1; };
    drawShape({ box: prm.box, circle: pc }, d.shape, d.color || '#ccc', [0, 0, d.w, d.h], [0, 1], {});
  }

  return {
    cam, resize, render, pick, drawIcon, screenToWorld, proj, rotP,
    panBy(dx, dy) {
      const [ca, cb] = rotP(cam.x, cam.y);
      const U = ca - cb - dx / (cam.zoom * TW / 2), V = ca + cb - dy / (cam.zoom * TH / 2);
      const [x, y] = unrotP((U + V) / 2, (V - U) / 2);
      cam.x = Math.max(-2, Math.min(N + 2, x)); cam.y = Math.max(-2, Math.min(N + 2, y));
    },
    zoomBy(f) { cam.zoom = Math.max(.4, Math.min(3, cam.zoom * f)); },
    rotate(d) { cam.rot = (cam.rot + d + 4) & 3; },
    portrait(cv, name, color, mood) {
      const c = cv.getContext('2d'), w = cv.width, hh = hash(name);
      c.clearRect(0, 0, w, w); c.fillStyle = shade(color, .5); c.fillRect(0, 0, w, w);
      c.fillStyle = color; c.beginPath(); c.roundRect(w * .2, w * .68, w * .6, w * .4, w * .12); c.fill();
      c.fillStyle = SKIN[hh % SKIN.length]; c.beginPath(); c.arc(w / 2, w * .42, w * .24, 0, 7); c.fill();
      c.fillStyle = HAIR[(hh >> 3) % HAIR.length]; c.beginPath(); c.arc(w / 2, w * .38, w * .25, Math.PI, 0); c.fill();
      c.fillStyle = '#222'; c.beginPath(); c.arc(w * .42, w * .44, w * .028, 0, 7); c.arc(w * .58, w * .44, w * .028, 0, 7); c.fill();
      c.strokeStyle = '#222'; c.lineWidth = w * .03; c.beginPath(); const m = (mood - 50) / 50; c.arc(w / 2, w * (.52 + (m < 0 ? .1 : 0)), w * .08, m >= 0 ? .15 * Math.PI : 1.15 * Math.PI, m >= 0 ? .85 * Math.PI : 1.85 * Math.PI); c.stroke();
    },
  };
}
