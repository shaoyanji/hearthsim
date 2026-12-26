// WebAudio blips and a quiet generated ambience. The context is only created after a user gesture.
let ctx = null, master = null, ambient = null, noiseBuf = null;
const last = {};

export function ensure() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.25;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

function tone(freq, t0, dur, type = 'square', vol = 0.3, slide = 0) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise(t0, dur, f0, f1, vol = 0.25) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = 'bandpass';
  f.frequency.setValueAtTime(f0, t0); f.frequency.linearRampToValueAtTime(f1, t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t0); s.stop(t0 + dur + 0.02);
}
const SOUNDS = {
  munch: (t) => { tone(220, t, .06); tone(170, t + .09, .06); tone(210, t + .18, .06); },
  sizzle: (t) => noise(t, .35, 3000, 6000, .15),
  splash: (t) => noise(t, .3, 800, 2500, .2),
  page: (t) => tone(1200, t, .04, 'triangle', .2),
  tv: (t) => { tone(140, t, .2, 'sawtooth', .12); tone(210, t + .05, .2, 'sawtooth', .08); },
  click: (t) => tone(900, t, .03, 'square', .2),
  ring: (t) => { for (let i = 0; i < 3; i++) { tone(880, t + i * .16, .07, 'sine', .25); tone(660, t + i * .16 + .07, .07, 'sine', .25); } },
  type: (t) => { for (let i = 0; i < 4; i++) tone(1500 + i * 80, t + i * .05, .02, 'square', .1); },
  brush: (t) => noise(t, .2, 1500, 900, .12),
  music: (t) => [262, 330, 392, 523].forEach((f, i) => tone(f, t + i * .08, .12, 'triangle', .2)),
  clank: (t) => { tone(500, t, .05, 'square', .25); tone(320, t + .08, .08, 'square', .2); },
  snore: (t) => tone(90, t, .5, 'triangle', .25, -30),
  flush: (t) => noise(t, .6, 2500, 500, .22),
  blip: (t) => tone(660, t, .06, 'square', .2),
  levelup: (t) => [392, 494, 587, 784].forEach((f, i) => tone(f, t + i * .09, .16, 'square', .22)),
  coin: (t) => { tone(988, t, .07, 'square', .2); tone(1319, t + .07, .18, 'square', .2); },
  build: (t) => { tone(160, t, .1, 'square', .3, -60); noise(t, .08, 400, 300, .2); },
  reject: (t) => tone(120, t, .18, 'sawtooth', .22),
  chat: (t) => { tone(420 + Math.random() * 120, t, .05, 'triangle', .18); tone(380 + Math.random() * 150, t + .08, .05, 'triangle', .18); },
  bill: (t) => { tone(300, t, .15, 'square', .22); tone(220, t + .15, .25, 'square', .22); },
};
export function play(name, vol = 1) {
  if (!ctx || !SOUNDS[name]) return;
  const now = ctx.currentTime;
  if (now - (last[name] || 0) < 0.08) return;
  last[name] = now;
  const prev = master.gain.value;
  master.gain.value = 0.25 * vol;
  SOUNDS[name](now);
  master.gain.value = prev;
}

export function setAmbient(on, night = false) {
  if (!ensure()) return false;
  if (on && !ambient) {
    const g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    g.gain.value = 0.05;
    const os = [110, 164.8, 220.3].map((f) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(g); o.start(); return o; });
    lfo.frequency.value = 0.12; lg.gain.value = 0.025; lfo.connect(lg); lg.connect(g.gain); lfo.start();
    g.connect(master);
    ambient = { g, os, lfo, timer: setInterval(() => { if (ambient && ambient.night) tone(4200 + Math.random() * 300, ctx.currentTime, .05, 'sine', .04); }, 900), night };
  } else if (!on && ambient) {
    clearInterval(ambient.timer);
    ambient.os.forEach((o) => o.stop()); ambient.lfo.stop(); ambient.g.disconnect();
    ambient = null;
  }
  if (ambient) ambient.night = night;
  return !!ambient;
}
export const setNight = (n) => { if (ambient) ambient.night = n; };
