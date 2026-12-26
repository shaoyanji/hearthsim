//! C ABI for the JS shell. Single-threaded WASM, so thread_local state is fine.
//!
//! Snapshot (i32 array): header HDR ints, then SIM_STRIDE ints per Sim, then 2 ints
//! (friendship, romance) per Sim pair (a<b, row-major). Layout is documented below and
//! mirrored in web/sim.js; `sim_strides()` lets the shell verify they agree.
use crate::defs::Defs;
use crate::world::*;
use std::cell::RefCell;

pub const HDR: usize = 16;
pub const SIM_STRIDE: usize = 80;

struct Game {
    defs: Defs,
    world: World,
}
thread_local! {
    static GAME: RefCell<Option<Game>> = const { RefCell::new(None) };
    static DEFS: RefCell<Option<Defs>> = const { RefCell::new(None) };
    static SNAP: RefCell<Vec<i32>> = const { RefCell::new(Vec::new()) };
    static EVS: RefCell<Vec<i32>> = const { RefCell::new(Vec::new()) };
    static OUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn with<R>(f: impl FnOnce(&mut Game) -> R) -> Option<R> {
    GAME.with(|g| g.borrow_mut().as_mut().map(f))
}
fn set_out(s: String) -> u32 {
    OUT.with(|o| {
        *o.borrow_mut() = s.into_bytes();
        o.borrow().len() as u32
    })
}

#[no_mangle]
pub extern "C" fn sim_alloc(len: u32) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len as usize);
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}
#[no_mangle]
pub unsafe extern "C" fn sim_free(ptr: *mut u8, len: u32) {
    drop(Vec::from_raw_parts(ptr, 0, len as usize));
}
unsafe fn read_str(ptr: *const u8, len: u32) -> String {
    String::from_utf8_lossy(std::slice::from_raw_parts(ptr, len as usize)).into_owned()
}

/// Replace the built-in definitions (mods). Call before sim_init / sim_load.
/// Returns 0 on success, or minus the byte length of an error message readable via sim_out_ptr.
#[no_mangle]
pub unsafe extern "C" fn sim_set_defs(ptr: *const u8, len: u32) -> i32 {
    match Defs::parse(&read_str(ptr, len)) {
        Ok(d) => {
            DEFS.with(|x| *x.borrow_mut() = Some(d));
            0
        }
        Err(e) => -(set_out(e) as i32),
    }
}
fn current_defs() -> Defs {
    DEFS.with(|x| x.borrow().clone()).unwrap_or_else(Defs::default_defs)
}

#[no_mangle]
pub extern "C" fn sim_init(seed_lo: u32, seed_hi: u32) {
    let defs = current_defs();
    let world = World::new((seed_hi as u64) << 32 | seed_lo as u64, &defs);
    GAME.with(|g| *g.borrow_mut() = Some(Game { defs, world }));
}

#[no_mangle]
pub extern "C" fn sim_tick() {
    with(|g| g.world.tick(&g.defs));
}

/// Apply queued commands now (used while paused so the UI reflects them). Logged for replay
/// as if applied at the start of the next tick.
#[no_mangle]
pub extern "C" fn sim_flush() {
    with(|g| g.world.flush(&g.defs));
}

/// Command codes: 1 queue(sim,obj,inter) 2 social(sim,target,kind) 3 move(sim,x,y)
/// 4 cancel current(sim) 5 cancel at(sim,idx) 6 clear queue(sim) 7 place(def,x,y,rot)
/// 8 sell(obj) 9 edge(x,y,horiz*10+val) 10 floor(x,y,floor) 11 autonomy(on)
#[no_mangle]
pub extern "C" fn sim_cmd(kind: i32, a: i32, b: i32, c: i32, d: i32) {
    let cmd = match kind {
        1 => Cmd::Queue { sim: a as u8, obj: b as u32, inter: c as u16 },
        2 => Cmd::Social { sim: a as u8, target: b as u8, kind: c as u8 },
        3 => Cmd::Move { sim: a as u8, x: b as u8, y: c as u8 },
        4 => Cmd::CancelCur { sim: a as u8 },
        5 => Cmd::CancelAt { sim: a as u8, idx: b as u8 },
        6 => Cmd::ClearQueue { sim: a as u8 },
        7 => Cmd::Place { def: a as u16, x: b, y: c, rot: d as u8 },
        8 => Cmd::Sell { obj: a as u32 },
        9 => Cmd::SetEdge { x: a, y: b, horiz: c / 10 != 0, val: (c % 10) as u8 },
        10 => Cmd::SetFloor { x: a, y: b, floor: c as u8 },
        11 => Cmd::SetAutonomy { on: a != 0 },
        _ => return,
    };
    with(|g| g.world.push_cmd(cmd));
}

#[no_mangle]
pub extern "C" fn sim_strides() -> u32 {
    (HDR as u32) << 16 | SIM_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn sim_snapshot() -> u32 {
    let v = with(|g| snapshot(&g.defs, &g.world)).unwrap_or_default();
    SNAP.with(|b| {
        *b.borrow_mut() = v;
        b.borrow().len() as u32
    })
}
#[no_mangle]
pub extern "C" fn sim_snapshot_ptr() -> *const i32 {
    SNAP.with(|b| b.borrow().as_ptr())
}

/// Drains events into a flat i32 buffer (4 ints each: kind,a,b,c). Returns event count.
#[no_mangle]
pub extern "C" fn sim_events() -> u32 {
    let evs = with(|g| std::mem::take(&mut g.world.events)).unwrap_or_default();
    EVS.with(|b| {
        let mut b = b.borrow_mut();
        b.clear();
        for e in &evs {
            b.extend_from_slice(e);
        }
    });
    evs.len() as u32
}
#[no_mangle]
pub extern "C" fn sim_events_ptr() -> *const i32 {
    EVS.with(|b| b.borrow().as_ptr())
}

pub fn snapshot(d: &Defs, w: &World) -> Vec<i32> {
    let n = w.sims.len();
    let mut v = vec![0i32; HDR + n * SIM_STRIDE + n * n.saturating_sub(1)];
    v[0] = w.tick as i32;
    v[1] = (w.tick >> 32) as i32;
    v[2] = w.minute_of_day() as i32;
    v[3] = w.day() as i32;
    v[4] = w.funds.clamp(i32::MIN as i64, i32::MAX as i64) as i32;
    v[5] = n as i32;
    v[6] = w.layout_ver as i32;
    v[7] = w.autonomy as i32;
    v[8] = w.cmd_log_truncated as i32; // replay log full: divergence signal
    v[9] = w.cmd_log.len() as i32;
    for (i, s) in w.sims.iter().enumerate() {
        let o = HDR + i * SIM_STRIDE;
        let r = &mut v[o..o + SIM_STRIDE];
        r[0] = s.x;
        r[1] = s.y;
        r[2] = s.face as i32;
        let (mut act, mut cdef, mut cint, mut cobj, mut prog, mut partner) = (0, -1, -1, -1, 0, -1);
        if s.away.is_some() {
            act = 5;
        } else if let Some(c) = s.cur {
            act = match (c.act, c.phase) {
                (Act::PassOut, _) => 4,
                (Act::Social { .. }, 1) => 3,
                (Act::Obj { .. }, 1) => 2,
                _ => 1,
            };
            if let Act::Obj { obj, inter } = c.act {
                if let Some(oi) = w.obj_index(obj) {
                    cdef = w.objects[oi].di as i32;
                    cint = inter as i32;
                    cobj = obj as i32;
                }
            }
            if let Act::Social { target, .. } = c.act {
                partner = target as i32;
            }
            if c.phase == 1 && c.total > 0 {
                prog = ((c.total - c.left.min(c.total)) * 1000 / c.total) as i32;
            }
        }
        r[3] = act;
        r[4] = cdef;
        r[5] = cint;
        r[6] = cobj;
        r[7] = prog;
        r[8] = w.mood(d, s);
        r[9..17].copy_from_slice(&s.needs);
        for k in 0..d.skills.len().min(8) {
            let (l, pct) = level_of(s.xp.get(k).copied().unwrap_or(0));
            r[17 + k] = l as i32;
            r[25 + k] = pct;
        }
        r[33] = s.queue.len() as i32;
        for (qi, a) in s.queue.iter().take(8).enumerate() {
            let (k, a1, b1) = match *a {
                Act::Obj { obj, inter } => (1, obj as i32, inter as i32),
                Act::Social { target, kind } => (2, target as i32, kind as i32),
                Act::Move { x, y } => (3, x as i32, y as i32),
                Act::Work => (4, 0, 0),
                Act::PassOut => (5, 0, 0),
            };
            r[34 + qi * 3] = k;
            r[35 + qi * 3] = a1;
            r[36 + qi * 3] = b1;
        }
        r[58] = s.buffs.len().min(6) as i32;
        for (bi, b) in s.buffs.iter().take(6).enumerate() {
            r[59 + bi * 2] = b.0 as i32;
            r[60 + bi * 2] = (b.1 / TPM as u32) as i32;
        }
        r[71] = s.job.as_ref().map(|j| j.level as i32).unwrap_or(-1);
        r[72] = partner;
        r[73] = s.tx as i32;
        r[74] = s.ty as i32;
        r[75] = s.away.map(|a| (a.back.saturating_sub(w.tick) / TPM) as i32).unwrap_or(0);
        r[76] = s.job.as_ref().map(|j| j.days as i32).unwrap_or(0);
    }
    let mut o = HDR + n * SIM_STRIDE;
    for a in 0..n {
        for b in a + 1..n {
            let r = w.rel[pair_idx(n, a, b)];
            v[o] = r[0] as i32;
            v[o + 1] = r[1] as i32;
            o += 2;
        }
    }
    v
}

/// Static-ish world data: floors, edges, objects, Sim identities. Re-fetch when layout_ver changes.
#[no_mangle]
pub extern "C" fn sim_layout() -> u32 {
    let s = with(|g| {
        let w = &g.world;
        let objs: Vec<_> = w.objects.iter().map(|o| serde_json::json!({"id":o.id,"def":o.di,"x":o.x,"y":o.y,"rot":o.rot})).collect();
        let sims: Vec<_> = w
            .sims
            .iter()
            .map(|s| {
                let job = s.job.as_ref().and_then(|j| g.defs.job(&j.id).map(|jd| (jd.name.clone(), jd.levels[(j.level as usize).min(jd.levels.len() - 1)].title.clone())));
                serde_json::json!({"name":s.name,"color":s.color,"traits":s.traits,"job":job.as_ref().map(|j|&j.0),"title":job.as_ref().map(|j|&j.1)})
            })
            .collect();
        serde_json::json!({"ver":w.layout_ver,"floors":w.floors,"hwall":w.hwall,"vwall":w.vwall,"objects":objs,"sims":sims}).to_string()
    })
    .unwrap_or_default();
    set_out(s)
}

/// Last 40 relationship memories plus the stuck/accident/bill log, as JSON.
#[no_mangle]
pub extern "C" fn sim_memories() -> u32 {
    let s = with(|g| {
        let w = &g.world;
        let m: Vec<_> = w.mem.iter().rev().take(40).map(|m| serde_json::json!([m.tick, m.a, m.b, m.kind, m.topic, m.delta])).collect();
        let l: Vec<_> = w.log.iter().rev().take(40).map(|l| serde_json::json!([l.tick, l.kind, l.a, l.b, l.c])).collect();
        serde_json::json!({"memories":m,"log":l}).to_string()
    })
    .unwrap_or_default();
    set_out(s)
}

#[no_mangle]
pub extern "C" fn sim_out_ptr() -> *const u8 {
    OUT.with(|o| o.borrow().as_ptr())
}

/// Serialize a save: versioned envelope plus the defs fingerprint the world
/// was built under, so load can refuse content mismatches explicitly.
pub fn save_string(defs: &Defs, world: &World) -> String {
    serde_json::json!({
        "format": "hearthsim",
        "version": 1,
        "defs_version": defs.version,
        "defs_fingerprint": defs.fingerprint,
        "world": world,
    })
    .to_string()
}

/// Parse and validate a save against the active defs.
/// Returns the world ready to relink, or an error code:
/// 1 invalid/corrupt, 2 wrong format, 3 unsupported save version,
/// 4 defs mismatch (fingerprint differs, or a legacy save references
/// content the active defs no longer have).
pub fn load_string(defs: &Defs, text: &str) -> Result<World, i32> {
    let mut v: serde_json::Value = serde_json::from_str(text).map_err(|_| 1)?;
    if v.get("format").and_then(|f| f.as_str()) != Some("hearthsim") {
        return Err(2);
    }
    match v.get("version").and_then(|x| x.as_u64()) {
        Some(1) => {}
        _ => return Err(3),
    }
    if let Some(dv) = v.get("defs_version").and_then(|x| x.as_u64()) {
        if dv != defs.version as u64 {
            return Err(4);
        }
    }
    if let Some(fp) = v.get("defs_fingerprint").and_then(|x| x.as_str()) {
        if fp != defs.fingerprint {
            return Err(4);
        }
    }
    let wv = v.get_mut("world").map(|w| w.take()).ok_or(1)?;
    let mut world: World = serde_json::from_value(wv).map_err(|_| 1)?;
    // Legacy saves carry no fingerprint: if they reference content the
    // active defs lack, that is a defs mismatch (4), not corruption (1) --
    // and never a silent drop of objects in relink.
    let missing_content = world.objects.iter().any(|o| defs.obj_idx(&o.def).is_none())
        || world.sims.iter().any(|s| {
            s.traits.iter().any(|t| !defs.traits.iter().any(|td| &td.id == t))
                || s.job.as_ref().is_some_and(|j| defs.job(&j.id).is_none())
        });
    if missing_content {
        return Err(4);
    }
    world.validate(defs).map_err(|_| 1)?;
    world.relink(defs);
    world.layout_ver = world.layout_ver.wrapping_add(1);
    Ok(world)
}

#[no_mangle]
pub extern "C" fn sim_save() -> u32 {
    let s = with(|g| save_string(&g.defs, &g.world)).unwrap_or_default();
    set_out(s)
}

/// State hash (see World::state_hash), split lo/hi for JS.
#[no_mangle]
pub extern "C" fn sim_state_hash_lo() -> u32 {
    with(|g| g.world.state_hash() as u32).unwrap_or(0)
}
#[no_mangle]
pub extern "C" fn sim_state_hash_hi() -> u32 {
    with(|g| (g.world.state_hash() >> 32) as u32).unwrap_or(0)
}

/// Returns 0 on success, 1 invalid/corrupt, 2 wrong format,
/// 3 unsupported save version, 4 defs mismatch. Game state is untouched
/// on failure.
#[no_mangle]
pub unsafe extern "C" fn sim_load(ptr: *const u8, len: u32) -> i32 {
    let text = read_str(ptr, len);
    let defs = current_defs();
    match load_string(&defs, &text) {
        Ok(world) => {
            GAME.with(|g| *g.borrow_mut() = Some(Game { defs, world }));
            0
        }
        Err(code) => code,
    }
}
