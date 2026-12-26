// Thin wrapper over the sim.wasm C ABI. Layout constants mirror sim/src/api.rs.
export const HDR = 16, STRIDE = 80;
export const NEEDS = ['hunger', 'energy', 'bladder', 'hygiene', 'fun', 'social', 'comfort', 'room'];
export const EV = { START: 1, DONE: 2, LEVELUP: 3, SPEAK: 4, STUCK: 5, REJECT: 6, BILL: 7, PAY: 8, PROMOTE: 9,
  ACCIDENT: 10, PASSOUT: 11, SOCIAL: 12, LEAVE: 13, HOME: 14, BUILD: 15, NEWDAY: 16, BUFF: 17, CMDLOG_FULL: 18 };
export const CMD = { QUEUE: 1, SOCIAL: 2, MOVE: 3, CANCEL: 4, CANCEL_AT: 5, CLEAR: 6, PLACE: 7, SELL: 8, EDGE: 9, FLOOR: 10, AUTONOMY: 11 };
export const ACT = { IDLE: 0, WALK: 1, ACT: 2, SOCIAL: 3, PASSOUT: 4, AWAY: 5 };

export async function createSim(wasm, defsText) {
  const { instance } = await WebAssembly.instantiate(wasm, {});
  const x = instance.exports;
  const dec = new TextDecoder(), enc = new TextEncoder();
  const st = x.sim_strides();
  if (st >>> 16 !== HDR || (st & 0xffff) !== STRIDE) throw new Error('sim.wasm layout mismatch');
  const put = (s) => {
    const b = enc.encode(s), p = x.sim_alloc(b.length);
    new Uint8Array(x.memory.buffer, p, b.length).set(b);
    return [p, b.length];
  };
  const out = (len) => dec.decode(new Uint8Array(x.memory.buffer, x.sim_out_ptr(), len));
  if (defsText) {
    const [p, l] = put(defsText);
    const r = x.sim_set_defs(p, l);
    x.sim_free(p, l);
    if (r) throw new Error('defs.json: ' + out(-r));
  }
  const api = {
    init(seed) { x.sim_init(seed >>> 0, 0); },
    tick() { x.sim_tick(); },
    flush() { x.sim_flush(); },
    cmd(k, a = 0, b = 0, c = 0, d = 0) { x.sim_cmd(k, a, b, c, d); x.sim_flush(); },
    snapshot() {
      const len = x.sim_snapshot();
      const a = new Int32Array(x.memory.buffer, x.sim_snapshot_ptr(), len);
      const n = a[5], sims = [];
      for (let i = 0; i < n; i++) {
        const o = HDR + i * STRIDE;
        const queue = [];
        for (let q = 0; q < a[o + 33] && q < 8; q++) queue.push({ k: a[o + 34 + q * 3], a: a[o + 35 + q * 3], b: a[o + 36 + q * 3] });
        const buffs = [];
        for (let q = 0; q < a[o + 58]; q++) buffs.push({ id: a[o + 59 + q * 2], min: a[o + 60 + q * 2] });
        sims.push({
          x: a[o] / 1000, y: a[o + 1] / 1000, face: a[o + 2], act: a[o + 3], def: a[o + 4], inter: a[o + 5], obj: a[o + 6],
          prog: a[o + 7] / 1000, mood: a[o + 8], needs: Array.from(a.subarray(o + 9, o + 17), (v) => v / 1000),
          lv: Array.from(a.subarray(o + 17, o + 22)), pct: Array.from(a.subarray(o + 25, o + 30)),
          qlen: a[o + 33], queue, buffs, jobLevel: a[o + 71], partner: a[o + 72], tx: a[o + 73], ty: a[o + 74],
          awayMin: a[o + 75], days: a[o + 76],
        });
      }
      const rel = {};
      let o = HDR + n * STRIDE;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++, o += 2) rel[i * n + j] = { fr: a[o], ro: a[o + 1] };
      const tick = a[0] >>> 0;
      return { tick, minute: a[2], day: a[3], funds: a[4], n, layoutVer: a[6], autonomy: !!a[7], cmdLogTruncated: !!a[8], cmdLogLen: a[9], sims, rel };
    },
    events() {
      const c = x.sim_events();
      const a = new Int32Array(x.memory.buffer, x.sim_events_ptr(), c * 4);
      const evs = [];
      for (let i = 0; i < c; i++) evs.push({ k: a[i * 4], a: a[i * 4 + 1], b: a[i * 4 + 2], c: a[i * 4 + 3] });
      return evs;
    },
    layout() { return JSON.parse(out(x.sim_layout())); },
    memories() { return JSON.parse(out(x.sim_memories())); },
    save() { return out(x.sim_save()); },
    /** Canonical world-state hash as 16 hex chars; stable across save/load and replay. */
    stateHash() {
      const lo = x.sim_state_hash_lo() >>> 0, hi = x.sim_state_hash_hi() >>> 0;
      return hi.toString(16).padStart(8, '0') + lo.toString(16).padStart(8, '0');
    },
    /** 0 ok, 1 invalid/corrupt, 2 wrong format, 3 unsupported version, 4 defs mismatch. Game state is untouched on failure. */
    load(text) {
      const [p, l] = put(text);
      const r = x.sim_load(p, l);
      x.sim_free(p, l);
      return r;
    },
  };
  return api;
}
