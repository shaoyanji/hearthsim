// Browser end-to-end test. Needs playwright-core and a Chromium (set PW_CORE and CHROME env vars).
import { createRequire } from 'node:module';
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_CORE || 'playwright-core');
const root = fileURLToPath(new URL('../web', import.meta.url));
const shots = process.env.SHOTS || '.toolchain';
const tag = (process.env.RENDERER || 'webgpu');
const { srv, url } = await serve(root);
// RENDERER=webgpu (default) runs Chromium with a software WebGPU adapter; RENDERER=2d forces the Canvas2D fallback.
const RENDERER = process.env.RENDERER || 'webgpu';
const gpuArgs = ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--ignore-gpu-blocklist'];
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', ...(RENDERER === '2d' ? ['--disable-gpu'] : gpuArgs)] });
// Headless software adapters can't present to a webgpu canvas, so the GPU run reads frames back (?gpureadback).
const QUERY = RENDERER === '2d' ? '?renderer=2d' : '?gpureadback';
const ctx = await b.newContext({ viewport: { width: 1280, height: 760 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
const H = () => page.evaluate(() => { const a = __hearth.app; return { tick: a.snap.tick, funds: a.snap.funds, day: a.snap.day, objs: a.layout.objects.length, speed: a.state.speed }; });
const step = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) __hearth.sim.tick(); }, n);
// Software WebGPU only manages a few frames per second; wait for fresh frames before screenshots.
const fresh = (n = 2) => page.evaluate(async (n) => { const st = __hearth.app.renderer.stats; if (!st) return; const p0 = st.presented; while (st.presented < p0 + n) await new Promise((r) => setTimeout(r, 30)); }, n);
const shot = async (name) => { await fresh(); await page.screenshot({ path: `${shots}/${tag}-${name}.png` }); };
let ok = 0; const pass = (m) => { ok++; console.log('ok  -', m); };

await page.goto(url + QUERY);
console.log('renderer:', await page.evaluate(async () => { while (!window.__hearth) await new Promise((r) => setTimeout(r, 50)); return __hearth.app.renderer.kind; }));
await page.waitForFunction(() => window.__hearth);
await page.waitForTimeout(1500);
assert((await H()).tick > 5); pass('loop runs at 1x');

// Pause with Space, ticks stop.
await page.keyboard.press('Space');
let t0 = (await H()).tick; await page.waitForTimeout(500);
assert.equal((await H()).tick, t0); pass('space pauses');
await page.keyboard.press('Space');

// Click the fridge: menu appears, choose item, sim queues it.
const fridge = await page.evaluate(() => { const a = __hearth.app, o = a.layout.objects.find((o) => a.defs.objects[o.def].id === 'fridge'); const p = a.renderer.proj(o.x + .5, o.y + .5, 1.55); return { x: p[0], y: p[1], hit: a.renderer.pick(p[0], p[1], { layout: a.layout, snap: a.snap, defs: a.defs }).type }; });
console.log('    fridge pick ->', fridge.hit);
await page.mouse.click(fridge.x, fridge.y);
await page.waitForSelector('#menu:not([hidden])');
assert.match(await page.textContent('#menu'), /Grab Snack/); pass('object menu lists interactions');
await page.click('#menu button');
await page.waitForTimeout(300);
await shot('menu');
const q = await page.evaluate(() => { const s = __hearth.app.snap.sims[0]; return s.act + '/' + s.qlen; });
assert.notEqual(q, '0/0'); pass('queued action reaches the sim: ' + q);

// Speed 3x moves time faster.
await page.click('#speed button[data-s="2"]');
t0 = (await H()).tick; await page.waitForTimeout(1000);
const dt = (await H()).tick - t0; assert(dt >= 22 && dt <= 40, 'ticks at 3x: ' + dt); pass('3x speed: ' + dt + ' ticks/s');
await page.click('#speed button[data-s="1"]');

// Camera rotate/zoom keys do not throw and change the camera.
await page.keyboard.press('e'); await page.keyboard.press('+');
assert.equal(await page.evaluate(() => __hearth.app.renderer.cam.rot), 1); pass('camera rotates 90°');
if (RENDERER !== '2d') assert.equal(await page.evaluate(() => __hearth.app.renderer.kind), 'webgpu-readback', 'WebGPU renderer must be active');
await page.waitForTimeout(200); await shot('rot');
await page.keyboard.press('q');

// Build mode: buy a plant, check funds & object count.
await page.keyboard.press('b');
await page.waitForSelector('#build:not([hidden])');
const before = await H();
await page.click('#catalog .item:has-text("Potted Plant")');
const spot = await page.evaluate(() => { // a free outdoor tile that is visible above the build panel
  const r = __hearth.app.renderer;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const outside = x >= 23 || x < 5 || y < 5 || y >= 21;
    const p = r.proj(x + .5, y + .5, 0);
    if (outside && p[0] > 300 && p[0] < 900 && p[1] > 90 && p[1] < 380) return { x: p[0], y: p[1], tx: x, ty: y };
  }
});
await page.mouse.move(spot.x, spot.y); await page.waitForTimeout(100);
await shot('build');
await page.mouse.click(spot.x, spot.y);
await page.waitForTimeout(300);
const after = await H();
assert.equal(after.objs, before.objs + 1); assert(after.funds <= before.funds - 60 + 10); pass(`bought object (funds ${before.funds} -> ${after.funds})`);
// Wall tool drag.
await page.click('#build button[data-t="wall"]');
const [a, c] = await page.evaluate(({ tx, ty }) => { const r = __hearth.app.renderer; return [r.proj(tx + 1, ty + 4, 0), r.proj(tx + 4, ty + 4, 0)]; }, spot);
await page.mouse.move(a[0], a[1]); await page.mouse.down(); await page.mouse.move((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, { steps: 4 }); await page.mouse.move(c[0], c[1], { steps: 4 }); await page.mouse.up();
await page.waitForTimeout(200);
const walls = await page.evaluate(({ ty }) => __hearth.app.layout.hwall.filter((v, i) => Math.floor(i / 32) === ty + 4 && v === 1).length, spot);
assert(walls >= 3, 'walls drawn: ' + walls); pass('wall tool built ' + walls + ' segments');
await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('b');

// Autosave + reload restores state.
await page.keyboard.press('Control+s'); await page.waitForTimeout(300);
const saved = await H();
await page.reload(); await page.waitForFunction(() => window.__hearth); await page.waitForTimeout(500);
const re = await H();
assert(re.objs === saved.objs && re.tick >= saved.tick && re.tick < saved.tick + 60, JSON.stringify([saved, re])); pass('reload restores the autosave');

// Export + import round trip.
await page.click('#menubtn'); 
const dl = page.waitForEvent('download');
await page.click('[data-a="export"]');
const file = await dl; const path = await file.path();
const text = (await import('node:fs')).readFileSync(path, 'utf8');
assert.equal(JSON.parse(text).format, 'hearthsim'); pass('export downloads a versioned save (' + text.length + ' bytes)');
const bad = await page.evaluate(() => __hearth.sim.load('{"format":"nope"}')); assert.equal(bad, 2);
const bad2 = await page.evaluate(() => __hearth.sim.load('{"format":"hearthsim","version":99,"world":{}}')); assert.equal(bad2, 3);
assert.equal(await page.evaluate((t) => __hearth.sim.load(t), text), 0); pass('import validates and loads');
// Defs-fingerprint mismatch and corrupt saves are refused, state untouched.
const guard = await page.evaluate((t) => {
  const sim = __hearth.sim, before = sim.stateHash();
  const v = JSON.parse(t); v.defs_fingerprint = '0000000000000000';
  const mismatch = sim.load(JSON.stringify(v));
  const w = JSON.parse(t); w.world.rel = []; w.world.sims[0].buffs = [[999, 100]];
  const corrupt = sim.load(JSON.stringify(w));
  return { mismatch, corrupt, unchanged: sim.stateHash() === before, hash: before };
}, text);
assert.equal(guard.mismatch, 4, 'defs mismatch refused');
assert.equal(guard.corrupt, 1, 'corrupt save refused');
assert(guard.unchanged, 'failed loads leave state untouched');
assert.match(guard.hash, /^[0-9a-f]{16}$/);
pass('save safety: mismatch/corrupt refused, hash stable');

// Service worker caches the app; it then works offline.
await page.evaluate(() => navigator.serviceWorker.ready);
await page.waitForTimeout(800);
await ctx.setOffline(true);
await page.reload(); await page.waitForFunction(() => window.__hearth, null, { timeout: 8000 });
assert((await H()).tick >= 0); pass('app boots offline via service worker');
await ctx.setOffline(false);

// Frame rate sample (software GPU in CI is far slower than real hardware; this only checks the loop keeps going).
const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / 2); }; requestAnimationFrame(f); }));
console.log('    rAF rate:', fps.toFixed(0), 'fps');
// Night scene screenshot.
await page.evaluate(() => { for (let i = 0; i < 5 * 60 * 14; i++) __hearth.sim.tick(); });
await page.waitForTimeout(600); await shot('night');

// Mobile layout + touch.
await page.setViewportSize({ width: 390, height: 780 });
await page.waitForTimeout(400);
await shot('mobile');
await page.setViewportSize({ width: 1280, height: 760 });

assert.deepEqual(errors, [], 'console errors: ' + errors.join('\n')); pass('no console errors');
console.log(`\n${ok} checks passed`);
await b.close(); srv.close();
