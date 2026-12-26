// WebGPU renderer: instanced, lit, shadow-mapped, 4x MSAA orthographic 3D scene.
// Same interface as render.js so app.js can swap them. Text bubbles go on a small 2D overlay canvas.
import { ACT } from './sim.js';
import { createRenderer as create2D, drawShape, bubble, objRect, objHeight, DIRS, FRONT, NEED_WORDS, SIT_ANIMS, STOOL, SKIN, HAIR, hash } from './render.js';

const N = 32;
const SHADOW = 2048;
const WGSL = /* wgsl */ `
struct Globals {
  vp: mat4x4f,
  sunVp: mat4x4f,
  sunDir: vec4f,
  sunCol: vec4f,
  amb: vec4f,
  misc: vec4f,
  lights: array<vec4f, 8>,
};
@group(0) @binding(0) var<uniform> g: Globals;
@group(1) @binding(0) var shadowTex: texture_depth_2d;
@group(1) @binding(1) var shadowSamp: sampler_comparison;

struct VIn {
  @location(0) pos: vec3f, @location(1) nrm: vec3f,
  @location(2) m0: vec4f, @location(3) m1: vec4f, @location(4) m2: vec4f, @location(5) m3: vec4f,
  @location(6) col: vec4f, @location(7) prm: vec4f,
};
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) wpos: vec3f, @location(1) nrm: vec3f, @location(2) col: vec4f, @location(3) prm: vec4f, @location(4) sh: vec3f,
};

@vertex fn vs_main(i: VIn) -> VOut {
  let m = mat4x4f(i.m0, i.m1, i.m2, i.m3);
  let w = m * vec4f(i.pos, 1.0);
  var o: VOut;
  o.clip = g.vp * w;
  o.wpos = w.xyz;
  o.nrm = normalize((m * vec4f(i.nrm, 0.0)).xyz);
  o.col = i.col;
  o.prm = i.prm;
  let sc = g.sunVp * w;
  o.sh = vec3f(sc.x * 0.5 + 0.5, -sc.y * 0.5 + 0.5, sc.z);
  return o;
}

@vertex fn vs_shadow(i: VIn) -> @builtin(position) vec4f {
  let m = mat4x4f(i.m0, i.m1, i.m2, i.m3);
  return g.sunVp * (m * vec4f(i.pos, 1.0));
}

@fragment fn fs_main(i: VOut) -> @location(0) vec4f {
  let n = normalize(i.nrm);
  let ndl = max(dot(n, g.sunDir.xyz), 0.0);
  var vis = 0.0;
  let texel = 1.0 / ${SHADOW}.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      vis += textureSampleCompare(shadowTex, shadowSamp, i.sh.xy + vec2f(f32(x), f32(y)) * texel, i.sh.z - 0.002);
    }
  }
  vis = vis / 9.0;
  var light = g.amb.rgb + g.sunCol.rgb * ndl * vis;
  let nl = u32(g.misc.y);
  for (var k = 0u; k < nl; k++) {
    let L = g.lights[k];
    let d = L.xyz - i.wpos;
    let dist = length(d);
    let att = clamp(1.0 - dist / L.w, 0.0, 1.0);
    light += vec3f(1.0, 0.78, 0.45) * att * att * 1.4 * max(dot(n, d / max(dist, 0.001)), 0.25) * g.amb.w;
  }
  let lit = i.col.rgb * light;
  return vec4f(mix(lit, i.col.rgb, i.prm.x), i.col.a);
}
`;

// ---------- small matrix library (column-major) ----------
const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const chain = (...m) => m.reduce(mul);
const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const Sc = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const Ry = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
const Rx = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
const Rz = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function lookAt(eye, tgt, up) {
  const z = norm([eye[0] - tgt[0], eye[1] - tgt[1], eye[2] - tgt[2]]), x = norm(cross(up, z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
}
function ortho(l, r, b, t, n, f) {
  return [2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, 1 / (n - f), 0, -(r + l) / (r - l), -(t + b) / (t - b), n / (n - f), 1];
}

// ---------- colors ----------
const colCache = new Map();
function parseColor(s) {
  let v = colCache.get(s);
  if (v) return v;
  if (s[0] === '#') { const n = parseInt(s.slice(1), 16); v = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
  else { const m = s.match(/(\d+)\D+(\d+)\D+(\d+)/); v = [m[1] / 255, m[2] / 255, m[3] / 255]; }
  colCache.set(s, v);
  return v;
}
function hsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

// ---------- meshes ----------
function cubeMesh() {
  const faces = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]];
  const v = [], idx = [];
  faces.forEach(([n, u, w], f) => {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) v.push(...[0, 1, 2].map((k) => n[k] * .5 + u[k] * .5 * a + w[k] * .5 * b), ...n);
    idx.push(f * 4, f * 4 + 1, f * 4 + 2, f * 4, f * 4 + 2, f * 4 + 3);
  });
  return { v: new Float32Array(v), i: new Uint16Array(idx) };
}
function sphereMesh(lat = 8, lon = 14) {
  const v = [], idx = [];
  for (let a = 0; a <= lat; a++) for (let b = 0; b <= lon; b++) {
    const th = a / lat * Math.PI, ph = b / lon * Math.PI * 2, x = Math.sin(th) * Math.cos(ph), y = Math.cos(th), z = Math.sin(th) * Math.sin(ph);
    v.push(x * .5, y * .5, z * .5, x, y, z);
  }
  for (let a = 0; a < lat; a++) for (let b = 0; b < lon; b++) { const p = a * (lon + 1) + b, q = p + lon + 1; idx.push(p, p + 1, q, p + 1, q + 1, q); }
  return { v: new Float32Array(v), i: new Uint16Array(idx) };
}
function octaMesh() {
  const P = [[0, .5, 0], [0, -.5, 0], [.5, 0, 0], [-.5, 0, 0], [0, 0, .5], [0, 0, -.5]];
  const F = [[0, 4, 2], [0, 3, 4], [0, 5, 3], [0, 2, 5], [1, 2, 4], [1, 4, 3], [1, 3, 5], [1, 5, 2]];
  const v = [], idx = [];
  F.forEach((f, i) => {
    const [a, b, c] = f.map((k) => P[k]), n = norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
    for (const p of [a, b, c]) v.push(...p, ...n);
    idx.push(i * 3, i * 3 + 1, i * 3 + 2);
  });
  return { v: new Float32Array(v), i: new Uint16Array(idx) };
}

// ---------- instance lists ----------
class IList {
  constructor(cap = 256) { this.f = new Float32Array(cap * 24); this.n = 0; }
  grow() { if ((this.n + 1) * 24 > this.f.length) { const g = new Float32Array(this.f.length * 2); g.set(this.f); this.f = g; } }
  box(cx, cy, cz, sx, sy, sz, c, a = 1, em = 0) {
    this.grow();
    const f = this.f, o = this.n++ * 24;
    f[o] = sx; f[o + 1] = 0; f[o + 2] = 0; f[o + 3] = 0; f[o + 4] = 0; f[o + 5] = sy; f[o + 6] = 0; f[o + 7] = 0;
    f[o + 8] = 0; f[o + 9] = 0; f[o + 10] = sz; f[o + 11] = 0; f[o + 12] = cx; f[o + 13] = cy; f[o + 14] = cz; f[o + 15] = 1;
    f[o + 16] = c[0]; f[o + 17] = c[1]; f[o + 18] = c[2]; f[o + 19] = a; f[o + 20] = em; f[o + 21] = 0; f[o + 22] = 0; f[o + 23] = 0;
  }
  mat(M, c, a = 1, em = 0) {
    this.grow();
    const f = this.f, o = this.n++ * 24;
    for (let i = 0; i < 16; i++) f[o + i] = M[i];
    f[o + 16] = c[0]; f[o + 17] = c[1]; f[o + 18] = c[2]; f[o + 19] = a; f[o + 20] = em; f[o + 21] = 0; f[o + 22] = 0; f[o + 23] = 0;
  }
}

export async function createGPURenderer(canvas, defs) {
  if (!navigator.gpu) throw new Error('WebGPU not available');
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('No WebGPU adapter');
  const device = await adapter.requestDevice();
  // ?gpureadback renders to an offscreen texture and copies pixels to a 2D canvas. Used by headless tests,
  // where software adapters can render but not present to a webgpu canvas.
  const readback = new URLSearchParams(location.search).has('gpureadback');
  const gctx = readback ? null : canvas.getContext('webgpu');
  const rctx = readback ? canvas.getContext('2d') : null;
  if (!readback && !gctx) throw new Error('Could not get a webgpu canvas context');
  const format = readback ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat();
  gctx?.configure({ device, format, alphaMode: 'opaque' });
  let rbTex = null, rbBuf = null, rbRow = 0, rbBusy = false;
  device.addEventListener?.('uncapturederror', (e) => console.error('WebGPU error:', e.error?.message || e));
  let lost = null;
  // Release GPU memory promptly on navigation; some drivers stall the reload otherwise.
  addEventListener('pagehide', () => { lost = 'page hidden'; device.destroy(); });
  device.lost.then((i) => { lost = i.message || 'device lost'; console.error('WebGPU device lost:', i.reason, lost); });

  // ----- GPU resources -----
  const upload = (arr, usage) => { const b = device.createBuffer({ size: (arr.byteLength + 3) & ~3, usage: usage | GPUBufferUsage.COPY_DST, mappedAtCreation: false }); device.queue.writeBuffer(b, 0, arr); return b; };
  const meshes = {};
  for (const [k, m] of Object.entries({ cube: cubeMesh(), sphere: sphereMesh(), octa: octaMesh() })) {
    meshes[k] = { vb: upload(m.v, GPUBufferUsage.VERTEX), ib: upload(m.i, GPUBufferUsage.INDEX), n: m.i.length };
  }
  const uniform = device.createBuffer({ size: 320, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const shadowTex = device.createTexture({ size: [SHADOW, SHADOW], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  const shadowView = shadowTex.createView();
  const sampler = device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
  const bgl0 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bgl1 = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } }] });
  const bg0 = device.createBindGroup({ layout: bgl0, entries: [{ binding: 0, resource: { buffer: uniform } }] });
  const bg1 = device.createBindGroup({ layout: bgl1, entries: [{ binding: 0, resource: shadowView }, { binding: 1, resource: sampler }] });
  const module = device.createShaderModule({ code: WGSL });
  const info = await module.getCompilationInfo();
  const errs = info.messages.filter((m) => m.type === 'error');
  if (errs.length) throw new Error('WGSL: ' + errs.map((m) => `${m.lineNum}: ${m.message}`).join('; '));
  const vbufs = [
    { arrayStride: 24, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] },
    { arrayStride: 96, stepMode: 'instance', attributes: [2, 3, 4, 5, 6, 7].map((l, i) => ({ shaderLocation: l, offset: i * 16, format: 'float32x4' })) },
  ];
  device.pushErrorScope('validation');
  const shadowPipe = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [bgl0] }),
    vertex: { module, entryPoint: 'vs_shadow', buffers: vbufs },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 },
  });
  const mainLayout = device.createPipelineLayout({ bindGroupLayouts: [bgl0, bgl1] });
  const mk = (transparent) => device.createRenderPipeline({
    layout: mainLayout,
    vertex: { module, entryPoint: 'vs_main', buffers: vbufs },
    fragment: { module, entryPoint: 'fs_main', targets: [{ format, blend: transparent ? {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } } : undefined }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: !transparent, depthCompare: 'less' },
    multisample: { count: 4 },
  });
  const opaquePipe = mk(false), transPipe = mk(true);
  const verr = await device.popErrorScope();
  if (verr) throw new Error('WebGPU pipeline validation: ' + verr.message);

  let msaaView = null, depthView = null, msaaTex = null, depthTex = null, instBuf = null, instCap = 0;
  const overlay = document.createElement('canvas');
  overlay.id = 'overlay';
  overlay.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  canvas.after(overlay);
  const octx = overlay.getContext('2d');
  const helper = create2D(document.createElement('canvas'), defs); // icons + portraits reuse the 2D drawing code

  const cam = { x: 14, y: 14, zoom: 1, rot: 0, walls: 1 };
  let W = 1, H = 1, dpr = 1;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth || 1; H = canvas.clientHeight || 1;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    overlay.width = canvas.width; overlay.height = canvas.height;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    msaaTex?.destroy(); depthTex?.destroy();
    msaaTex = device.createTexture({ size: [canvas.width, canvas.height], sampleCount: 4, format, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    depthTex = device.createTexture({ size: [canvas.width, canvas.height], sampleCount: 4, format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    msaaView = msaaTex.createView(); depthView = depthTex.createView();
    if (readback) {
      rbTex?.destroy(); rbBuf?.destroy();
      rbTex = device.createTexture({ size: [canvas.width, canvas.height], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
      rbRow = Math.ceil(canvas.width * 4 / 256) * 256;
      rbBuf = device.createBuffer({ size: rbRow * canvas.height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    }
  }

  // ----- camera: 30 degree elevation orthographic, 1 world unit = 45.25 px at zoom 1 (matches the 2:1 isometric look) -----
  const EL = Math.PI / 6, PPU0 = 32 * Math.SQRT2;
  let vp = null, p0 = [0, 0], ax = [1, 0], ay = [0, 1];
  function camera() {
    let ex = Math.SQRT1_2, ez = Math.SQRT1_2;
    for (let i = 0; i < (cam.rot & 3); i++) [ex, ez] = [ez, -ex];
    const d = 60, eye = [cam.x + ex * Math.cos(EL) * d, Math.sin(EL) * d, cam.y + ez * Math.cos(EL) * d];
    const view = lookAt(eye, [cam.x, 0, cam.y], [0, 1, 0]), ppu = PPU0 * cam.zoom;
    vp = mul(ortho(-W / 2 / ppu, W / 2 / ppu, -H / 2 / ppu, H / 2 / ppu, 1, 160), view);
    p0 = proj(0, 0, 0);
    const a = proj(1, 0, 0), b = proj(0, 1, 0);
    ax = [a[0] - p0[0], a[1] - p0[1]]; ay = [b[0] - p0[0], b[1] - p0[1]];
  }
  function proj(x, y, z = 0) {
    const m = vp, X = x, Y = z, Z = y;
    const cx = m[0] * X + m[4] * Y + m[8] * Z + m[12], cy = m[1] * X + m[5] * Y + m[9] * Z + m[13], cw = m[3] * X + m[7] * Y + m[11] * Z + m[15];
    return [(cx / cw * .5 + .5) * W, (1 - (cy / cw * .5 + .5)) * H];
  }
  function screenToWorld(px, py) {
    const d0 = px - p0[0], d1 = py - p0[1], det = ax[0] * ay[1] - ax[1] * ay[0];
    return [(d0 * ay[1] - d1 * ay[0]) / det, (ax[0] * d1 - ax[1] * d0) / det];
  }

  // ----- scene building -----
  const L = { floor: new IList(2048), cube: new IList(1024), sph: new IList(256), oct: new IList(16), cubeT: new IList(256), sphT: new IList(64) };
  const prmFor = (alphaMul = 1) => ({
    box(x0, y0, x1, y1, z0, z1, col, a = 1) {
      a *= alphaMul;
      (a < 1 ? L.cubeT : L.cube).box((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2, Math.max(.002, x1 - x0), Math.max(.002, z1 - z0), Math.max(.002, y1 - y0), parseColor(col), a);
    },
    circle(x, y, z, r, col, a = 1) {
      a *= alphaMul;
      (a < 1 ? L.sphT : L.sph).box(x, z, y, r * 2, r * 2, r * 2, parseColor(col), a);
    },
  });
  const prm = prmFor(), ghostPrm = prmFor(.6);
  const floorCols = defs.floors.map((f) => parseColor(f.color));

  function emitWalls(f) {
    const hh = cam.walls === 0 ? .14 : cam.walls === 1 ? 1.05 : 2.6, full = cam.walls === 2, t = .06;
    const wc = '#e3dccd', wood = '#8a6b3e', glass = '#a9d6ee';
    const one = (x0, y0, x1, y1, v) => {
      if (v === 1) prm.box(x0, y0, x1, y1, 0, hh, wc);
      else if (v === 3) {
        const lo = full ? .9 : Math.min(.45, hh * .45);
        prm.box(x0, y0, x1, y1, 0, lo, wc);
        prm.box(x0, y0, x1, y1, lo, hh * (full ? .78 : 1), glass, .4);
        if (full) prm.box(x0, y0, x1, y1, hh * .78, hh, wc);
      } else if (v === 2) {
        const horiz = x1 - x0 > y1 - y0, p = .09;
        if (horiz) { prm.box(x0, y0, x0 + p, y1, 0, hh, wood); prm.box(x1 - p, y0, x1, y1, 0, hh, wood); }
        else { prm.box(x0, y0, x1, y0 + p, 0, hh, wood); prm.box(x0, y1 - p, x1, y1, 0, hh, wood); }
        if (full) prm.box(x0, y0, x1, y1, hh * .85, hh, wood);
      }
    };
    for (let y = 0; y <= N; y++) for (let x = 0; x < N; x++) { const v = f.layout.hwall[y * N + x]; if (v) one(x - t, y - t, x + 1 + t, y + t, v); }
    for (let y = 0; y < N; y++) for (let x = 0; x <= N; x++) { const v = f.layout.vwall[y * (N + 1) + x]; if (v) one(x - t, y - t, x + t, y + 1 + t, v); }
  }

  // limb helpers: poses are built from boxes under a root transform
  function limbArm(root, side, shoulderY, pitch, out, col) {
    L.cube.mat(chain(root, T(side * .25, shoulderY, 0), Rz(side * out), Rx(-pitch), T(0, -.28, 0), Sc(.1, .6, .1)), col);
  }
  function armPose(anim, side, t, sw, walking) {
    const s = Math.sin, r = side > 0;
    switch (anim) {
      case 'eat': return r ? [1.9 + .3 * s(t / 100), .1] : [.1, .08];
      case 'cook': case 'wash': return [.9 + .18 * s(t / 150 + side * 1.7), .12];
      case 'paint': return r ? [1.3 + .4 * s(t / 130 * 1.5), .15] : [.2, .1];
      case 'phone': return r ? [2.5, .3] : [.1, .08];
      case 'dance': return [2.4 + side * .5 * s(t / 140), .65];
      case 'fix': return r ? [1 + .8 * Math.abs(s(t / 150)), .1] : [.5, .1];
      case 'read': return [1.05, .1];
      case 'computer': case 'chess': return [.95 + .06 * s(t / 90 + side), .08];
      case 'talk': return r ? [1.3 + .4 * s(t / 120), .15] : [.15, .08];
      case 'mirror': return [2.6 + .15 * s(t / 150 + side), .35];
      default: return walking ? [-side * sw * .6, .06] : [.04 + .02 * s(t / 600), .07];
    }
  }

  function emitSim(f, i, sm, prevSm) {
    const meta = f.layout.sims[i];
    let x = sm.x, y = sm.y;
    if (prevSm && f.alpha < 1 && Math.abs(prevSm.x - sm.x) < 1.5 && Math.abs(prevSm.y - sm.y) < 1.5) { x = prevSm.x + (sm.x - prevSm.x) * f.alpha; y = prevSm.y + (sm.y - prevSm.y) * f.alpha; }
    let anim = 'idle', pose = 'stand', z = 0, o = null, def = null;
    if (sm.act === ACT.ACT && sm.def >= 0) { def = f.defs.objects[sm.def]; anim = def.interactions[sm.inter].anim; o = f.layout.objects.find((q) => q.id === sm.obj); }
    let fx = DIRS[sm.face][0], fy = DIRS[sm.face][1], lieYaw = 0, stool = false;
    if (o) {
      const r = objRect(o, def), cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, fv = FRONT[o.rot % 4];
      if (anim === 'sleep') {
        pose = 'lie'; x = cx; y = cy; z = def.shape === 'sofa' ? .5 : .62;
        lieYaw = Math.atan2(fv[0], fv[1]) + (def.shape === 'sofa' ? Math.PI / 2 : 0);
      } else if (anim === 'bath') { pose = 'bath'; x = cx; y = cy; }
      else if (anim === 'shower') { x = cx; y = cy; }
      else if (SIT_ANIMS[anim]) {
        pose = 'sit';
        if (def.shape === 'sofa' || def.shape === 'armchair' || def.shape === 'toilet') { x = cx; y = cy; z = def.shape === 'toilet' ? .35 : .3; fx = fv[0]; fy = fv[1]; }
        else { fx = -fv[0]; fy = -fv[1]; stool = !!STOOL[anim]; }
      } else { const dx = cx - x, dy = cy - y; if (dx || dy) { fx = Math.sign(dx); fy = Math.sign(dy); } }
    }
    if (sm.act === ACT.PASSOUT) { pose = 'lie'; anim = 'sleep'; z = .12; lieYaw = i * 1.7; }
    else if (sm.act === ACT.SOCIAL) { anim = 'talk'; const p = f.snap.sims[sm.partner]; if (p) { fx = Math.sign(p.x - x); fy = Math.sign(p.y - y); } }
    else if (sm.act === ACT.WALK) pose = 'walk';

    const hh = hash(meta.name), t = f.t, ph = t / 110 + (hh % 7), sw = Math.sin(ph), walking = pose === 'walk';
    const bob = walking ? Math.abs(sw) * .05 : Math.sin(t / 600 + hh) * .01;
    const skin = parseColor(SKIN[hh % SKIN.length]), hair = parseColor(HAIR[(hh >> 3) % HAIR.length]), shirt = parseColor(meta.color), pants = [.22, .25, .36], dark = [.08, .08, .1];
    const yaw = Math.atan2(fx, fy);
    let root, hip = .8;
    if (pose === 'lie') root = chain(T(x, z + .12, y), Ry(lieYaw), Rx(-Math.PI / 2), T(0, -.875, 0));
    else root = chain(T(x, z + bob, y), Ry(yaw));
    if (pose === 'sit') hip = .45;
    if (pose === 'bath') { hip = .45; root = chain(T(x, .08, y), Ry(yaw)); }
    if (stool) L.cube.box(x, .2, y, .42, .4, .42, parseColor('#8a6b3e'));

    // legs
    if (pose === 'sit' || pose === 'bath') {
      for (const s of [-1, 1]) {
        L.cube.mat(chain(root, T(s * .09, hip, 0), Rx(-Math.PI / 2), T(0, -.2, 0), Sc(.15, .4, .17)), pants);
        L.cube.mat(chain(root, T(s * .09, hip - .22, .4), Sc(.14, .45, .15)), pants);
      }
    } else for (const s of [-1, 1]) {
      const ang = walking ? sw * .6 * s : 0;
      L.cube.mat(chain(root, T(s * .09, hip, 0), Rx(-ang), T(0, -.4, 0), Sc(.15, .8, .17)), pants);
    }
    // torso, arms, head
    const bodyY = hip + .3, shY = hip + .58;
    L.cube.mat(chain(root, T(0, bodyY, 0), Sc(.38, .62, .24)), shirt);
    for (const s of [-1, 1]) { const [p, out] = armPose(anim, s, t, sw, walking); limbArm(root, s, shY, p, out, shirt); L.sph.mat(chain(root, T(s * .25, shY - .6, 0), Rz(s * out), Rx(-p), T(0, 0, 0), Sc(.1, .1, .1)), skin); }
    const headY = hip + .84;
    L.sph.mat(chain(root, T(0, headY, 0), Sc(.36, .38, .36)), skin);
    L.sph.mat(chain(root, T(0, headY + .03, -.035), Sc(.4, .4, .38)), hair);
    for (const s of [-1, 1]) L.sph.mat(chain(root, T(s * .07, headY + .01, .175), Sc(.05, .05, .04)), dark);

    if (anim === 'shower') for (let k = 0; k < 9; k++) L.sphT.box(x + ((k % 3) - 1) * .18, 1.9 - ((t / 90 + k * 3.1) % 10) * .18, y + (Math.floor(k / 3) - 1) * .18, .05, .1, .05, [.65, .82, .95], .8, 1);

    // plumbob and selection ring
    const col = hsl(Math.round(sm.mood * 1.2), .85, .52), py = z + 2.25 + Math.sin(t / 400 + i) * .06;
    L.oct.mat(chain(T(x, py, y), Ry(t / 500 + i), Sc(.26, .46, .26)), col, 1, 1);
    if (f.sel === i) L.sphT.box(x, .04, y, 1.0, .02, 1.0, [1, .9, .4], .75, 1);

    const [sx, sy] = proj(x, y, z + 1.0);
    sm._sx = sx; sm._sy = sy; sm._top = proj(x, y, z + 2.45)[1]; sm._anim = anim;
  }

  const DEBUG = new URLSearchParams(location.search).has('gpudebug');
  let dbgFrames = 0;
  // Frame pacing: never queue more than 2 frames on the GPU (slow or software adapters would otherwise build an
  // unbounded backlog). Skipped frames still update the overlay so bubbles track the latest positions.
  let inFlight = 0;
  const stats = { submitted: 0, done: 0, presented: 0, skipped: 0 };
  function render(f) {
    if (lost) return;
    if (inFlight >= 2) { stats.skipped++; return; }
    if (DEBUG && dbgFrames < 3) { dbgFrames++; device.pushErrorScope('validation'); device.pushErrorScope('out-of-memory'); }
    camera();
    for (const k in L) L[k].n = 0;
    const night = f.night, t = f.tool || {};
    // ground + floors
    L.floor.box(16, -.2, 16, 90, .2, 90, parseColor('#2c4a33'));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fl = f.layout.floors[y * N + x], c = floorCols[fl] || floorCols[0], k = (x + y) % 2 ? 1 : .94;
      L.floor.box(x + .5, -.04, y + .5, 1, .08, 1, [c[0] * k, c[1] * k, c[2] * k]);
    }
    const tile = (x, y, c, a) => L.cubeT.box(x + .5, .035, y + .5, 1, .02, 1, c, a, .6);
    if (f.hover && S_NONE.indexOf(t.kind) < 0) { const x = Math.floor(f.hover[0]), y = Math.floor(f.hover[1]); if (x >= 0 && y >= 0 && x < N && y < N) tile(x, y, [1, 1, 1], .22); }
    if (t.ghost) {
      const d = f.defs.objects[t.ghost.di], r = objRect(t.ghost, d);
      for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) if (x >= 0 && y >= 0 && x < N && y < N) tile(x, y, t.ghost.ok ? [.3, .9, .45] : [.92, .27, .27], .5);
      drawShape(ghostPrm, d.shape, d.color || '#ccc', r, FRONT[t.ghost.rot % 4], {});
    }
    emitWalls(f);
    const busy = new Set(f.snap.sims.filter((s) => s.act === ACT.ACT).map((s) => s.obj));
    const lights = [];
    for (const o of f.layout.objects) {
      const d = f.defs.objects[o.def];
      drawShape(prm, d.shape, d.color || '#ccc', objRect(o, d), FRONT[o.rot % 4], { use: busy.has(o.id), t: f.t, night: night > .3 });
      if (d.shape === 'lamp' && lights.length < 8) lights.push([o.x + .5, 1.5, o.y + .5, 5]);
    }
    f.snap.sims.forEach((sm, i) => { if (sm.act !== ACT.AWAY) emitSim(f, i, sm, f.prev && f.prev.sims[i]); });
    if (t.wall) { const w = t.wall, cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2; L.cubeT.box(cx, .6, cy, Math.abs(w.x1 - w.x0) + .15, 1.2, Math.abs(w.y1 - w.y0) + .15, w.val === 0 ? [1, .4, .4] : [1, 1, 1], .6, 1); }
    if (t.edge) { const e = t.edge, cx = (e.x0 + e.x1) / 2, cy = (e.y0 + e.y1) / 2; L.cubeT.box(cx, .6, cy, Math.abs(e.x1 - e.x0) + .15, 1.2, Math.abs(e.y1 - e.y0) + .15, [1, 1, 1], .55, 1); }

    // ----- upload -----
    const order = [L.floor, L.cube, L.sph, L.oct, L.cubeT, L.sphT], off = [];
    let total = 0;
    for (const l of order) { off.push(total); total += l.n; }
    if (total > instCap) { instBuf?.destroy(); instCap = Math.max(total * 2, 4096); instBuf = device.createBuffer({ size: instCap * 96, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); }
    order.forEach((l, i) => { if (l.n) device.queue.writeBuffer(instBuf, off[i] * 96, l.f.buffer, l.f.byteOffset, l.n * 96); });
    const sunDir = norm([.35, .8, -.3]);
    const sunVp = mul(ortho(-26, 26, -26, 26, 1, 140), lookAt([16 + sunDir[0] * 60, sunDir[1] * 60, 16 + sunDir[2] * 60], [16, 0, 16], [0, 1, 0]));
    const u = new Float32Array(80);
    u.set(vp, 0); u.set(sunVp, 16);
    u.set([...sunDir, 0], 32);
    const sunI = 1 - .85 * night;
    u.set([1.0 * sunI, .94 * sunI, .84 * sunI + .1 * night, 1], 36);
    const dayA = [.5, .52, .56], nightA = [.17, .2, .36];
    u.set([dayA[0] + (nightA[0] - dayA[0]) * night, dayA[1] + (nightA[1] - dayA[1]) * night, dayA[2] + (nightA[2] - dayA[2]) * night, night], 40);
    u.set([f.t / 1000, lights.length, 0, 0], 44);
    lights.forEach((l, i) => u.set(l, 48 + i * 4));
    device.queue.writeBuffer(uniform, 0, u);

    // ----- draw -----
    const enc = device.createCommandEncoder();
    const draw = (pass, list, mesh, first) => { if (!list.n) return; pass.setVertexBuffer(0, mesh.vb); pass.setIndexBuffer(mesh.ib, 'uint16'); pass.drawIndexed(mesh.n, list.n, 0, 0, first); };
    const sp = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: shadowView, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
    sp.setPipeline(shadowPipe); sp.setBindGroup(0, bg0); sp.setVertexBuffer(1, instBuf);
    draw(sp, L.cube, meshes.cube, off[1]); draw(sp, L.sph, meshes.sphere, off[2]);
    sp.end();
    const bg = [.1 - .06 * night, .125 - .07 * night, .16 - .08 * night];
    const mp = enc.beginRenderPass({
      colorAttachments: [{ view: msaaView, resolveTarget: readback ? rbTex.createView() : gctx.getCurrentTexture().createView(), clearValue: { r: bg[0], g: bg[1], b: bg[2], a: 1 }, loadOp: 'clear', storeOp: 'discard' }],
      depthStencilAttachment: { view: depthView, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    mp.setBindGroup(0, bg0); mp.setBindGroup(1, bg1); mp.setVertexBuffer(1, instBuf);
    mp.setPipeline(opaquePipe);
    draw(mp, L.floor, meshes.cube, off[0]); draw(mp, L.cube, meshes.cube, off[1]); draw(mp, L.sph, meshes.sphere, off[2]); draw(mp, L.oct, meshes.octa, off[3]);
    mp.setPipeline(transPipe);
    draw(mp, L.cubeT, meshes.cube, off[4]); draw(mp, L.sphT, meshes.sphere, off[5]);
    mp.end();
    const doCopy = readback && !rbBusy;
    inFlight++;
    if (doCopy) enc.copyTextureToBuffer({ texture: rbTex }, { buffer: rbBuf, bytesPerRow: rbRow }, [canvas.width, canvas.height]);
    device.queue.submit([enc.finish()]);
    stats.submitted++;
    device.queue.onSubmittedWorkDone().then(() => { inFlight--; stats.done++; }, () => { inFlight--; });
    if (doCopy) {
      rbBusy = true;
      const w = canvas.width, h = canvas.height, buf = rbBuf, row = rbRow;
      buf.mapAsync(GPUMapMode.READ).then(() => {
        if (buf === rbBuf) {
          const src = new Uint8Array(buf.getMappedRange()), img = new ImageData(w, h);
          for (let y = 0; y < h; y++) img.data.set(src.subarray(y * row, y * row + w * 4), y * w * 4);
          rctx.putImageData(img, 0, 0);
          stats.presented++;
        }
        buf.unmap(); rbBusy = false;
      }).catch(() => { rbBusy = false; });
    }
    if (DEBUG && dbgFrames <= 3 && dbgFrames > 0) { const n = dbgFrames; device.popErrorScope().then((e) => e && console.error('GPU OOM frame', n, e.message)); device.popErrorScope().then((e) => e && console.error('GPU validation frame', n, e.message)); }

    // ----- 2D overlay: labels and bubbles -----
    octx.clearRect(0, 0, W, H);
    { const p = proj(10.5, 31.5, 0); octx.fillStyle = 'rgba(255,255,255,.4)'; octx.font = `${Math.max(9, 10 * cam.zoom)}px system-ui`; octx.textAlign = 'center'; octx.fillText('street', p[0], p[1] + 16 * cam.zoom); }
    f.snap.sims.forEach((sm, i) => {
      if (sm.act === ACT.AWAY || sm._sx === undefined) return;
      const sp2 = f.speech[i];
      if (sp2 && sp2.until > f.t) bubble(octx, sm._sx, sm._top - 4, sp2.text, 'speech', cam.zoom);
      else {
        let k = 0; for (let n = 1; n < 8; n++) if (sm.needs[n] < sm.needs[k]) k = n;
        if (sm.needs[k] < 22 && (f.sel === i || sm.needs[k] < 12) && sm.act !== ACT.ACT) bubble(octx, sm._sx, sm._top - 4, NEED_WORDS[k], 'thought', cam.zoom);
        else if (sm._anim === 'sleep') bubble(octx, sm._sx, sm._top - 4, 'Zzz', 'thought', cam.zoom);
      }
    });
  }
  const S_NONE = ['wall', 'door', 'window', 'erase'];

  function pick(px, py, f) {
    const sims = f.snap.sims;
    for (let i = sims.length - 1; i >= 0; i--) { const s = sims[i]; if (s.act === ACT.AWAY || s._sx === undefined) continue; if (Math.hypot(px - s._sx, py - s._sy) < 26 * Math.max(.7, cam.zoom)) return { type: 'sim', index: i }; }
    let best = null;
    for (const o of f.layout.objects) {
      const d = f.defs.objects[o.def], r = objRect(o, d), hz = objHeight(d);
      const pts = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].flatMap(([x, y]) => [proj(x, y, 0), proj(x, y, hz)]);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      if (px >= Math.min(...xs) && px <= Math.max(...xs) && py >= Math.min(...ys) && py <= Math.max(...ys)) {
        const depth = (r[0] + r[2]) / 2 + (r[1] + r[3]) / 2; // larger = closer to the camera at rot 0; rotate for other views
        const [a, b] = [(r[0] + r[2]) / 2 - 16, (r[1] + r[3]) / 2 - 16];
        let ex = 1, ez = 1; for (let i = 0; i < (cam.rot & 3); i++) [ex, ez] = [ez, -ex];
        const dd = a * ex + b * ez; void depth;
        if (!best || dd > best.depth) best = { type: 'obj', id: o.id, def: o.def, depth: dd };
      }
    }
    if (best) return best;
    const [wx, wy] = screenToWorld(px, py);
    return { type: 'ground', wx, wy };
  }

  return {
    kind: readback ? 'webgpu-readback' : 'webgpu', stats, cam, resize, render, pick, screenToWorld, proj,
    drawIcon: helper.drawIcon, portrait: helper.portrait,
    panBy(dx, dy) {
      const a = screenToWorld(W / 2, H / 2), b = screenToWorld(W / 2 - dx, H / 2 - dy);
      cam.x = Math.max(-2, Math.min(N + 2, cam.x + b[0] - a[0])); cam.y = Math.max(-2, Math.min(N + 2, cam.y + b[1] - a[1]));
    },
    zoomBy(k) { cam.zoom = Math.max(.4, Math.min(3, cam.zoom * k)); },
    rotate(d) { cam.rot = (cam.rot + d + 4) & 3; },
    adapterInfo: adapter.info ? `${adapter.info.vendor || ''} ${adapter.info.architecture || ''}`.trim() : '',
  };
}
