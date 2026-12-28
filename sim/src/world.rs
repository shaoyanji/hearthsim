//! World state and the fixed-step simulation.
use crate::defs::*;
use crate::path::*;
use serde::{Deserialize, Serialize};

pub const TPM: u64 = 5; // ticks per game minute (10 Hz => 2 game minutes per real second at 1x)
pub const START_MIN: u64 = 7 * 60;
pub const WALK: i32 = 250; // milli-tiles per tick
pub const CURB: (i32, i32) = (10, 31);
pub const HUNGER: usize = 0;
pub const ENERGY: usize = 1;
pub const BLADDER: usize = 2;
pub const HYGIENE: usize = 3;
pub const FUN: usize = 4;
pub const SOCIAL: usize = 5;
pub const COMFORT: usize = 6;
pub const ROOM: usize = 7;
const BASE_DECAY: [i32; 8] = [24, 21, 42, 17, 24, 17, 8, 0];
const MOOD_W: [i64; 8] = [20, 20, 16, 10, 10, 8, 8, 8];
const AWAY_FLOOR: [i32; 8] = [25_000, 12_000, 25_000, 30_000, 40_000, 40_000, 0, 0];
pub const QUEUE_MAX: usize = 8;

// Event kinds (see api.rs for payload layout).
pub const EV_START: i32 = 1;
pub const EV_DONE: i32 = 2;
pub const EV_LEVELUP: i32 = 3;
pub const EV_SPEAK: i32 = 4;
pub const EV_STUCK: i32 = 5;
pub const EV_REJECT: i32 = 6;
pub const EV_BILL: i32 = 7;
pub const EV_PAY: i32 = 8;
pub const EV_PROMOTE: i32 = 9;
pub const EV_ACCIDENT: i32 = 10;
pub const EV_PASSOUT: i32 = 11;
pub const EV_SOCIAL: i32 = 12;
pub const EV_LEAVE: i32 = 13;
pub const EV_HOME: i32 = 14;
pub const EV_BUILD: i32 = 15;
pub const EV_NEWDAY: i32 = 16;
pub const EV_BUFF: i32 = 17;
pub const EV_CMDLOG_FULL: i32 = 18;
/// Replay log capacity. Hitting it sets `cmd_log_truncated` and emits
/// EV_CMDLOG_FULL once, instead of silently diverging from replay.
pub const CMD_LOG_MAX: usize = 50_000;

pub const REJ_BUSY: i32 = 1;
pub const REJ_SKILL: i32 = 2;
pub const REJ_FUNDS: i32 = 3;
pub const REJ_NOTNEEDED: i32 = 4;
pub const REJ_UNREACHABLE: i32 = 5;
pub const REJ_UNAVAILABLE: i32 = 6;
pub const REJ_BLOCKED: i32 = 7;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
pub enum Act {
    Obj { obj: u32, inter: u16 },
    Social { target: u8, kind: u8 },
    Move { x: u8, y: u8 },
    Work,
    PassOut,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug)]
pub struct Cur {
    pub act: Act,
    /// 0 = walking to it, 1 = doing it.
    pub phase: u8,
    pub left: u32,
    pub total: u32,
    pub auto: bool,
    /// Passive side of a conversation: waits for the initiator.
    pub passive: bool,
    pub goal: (u8, u8),
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug)]
pub struct Away {
    pub back: u64,
    pub late: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct JobState {
    pub id: String,
    pub level: u8,
    pub days: u32,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Sim {
    pub name: String,
    pub color: String,
    pub traits: Vec<String>,
    pub decay: [i32; 8],
    pub likes: Vec<usize>,
    pub job: Option<JobState>,
    pub x: i32,
    pub y: i32,
    pub tx: u8,
    pub ty: u8,
    pub face: u8,
    pub needs: [i32; 8],
    pub queue: Vec<Act>,
    pub cur: Option<Cur>,
    pub path: Vec<(u8, u8)>,
    pub stuck: u32,
    pub replan: u32,
    pub buffs: Vec<(u16, u32)>,
    pub xp: Vec<i32>,
    pub away: Option<Away>,
    pub recent: Vec<(u32, u64)>,
    pub cd: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Object {
    pub id: u32,
    pub def: String,
    pub x: i32,
    pub y: i32,
    pub rot: u8,
    pub user: Option<u8>,
    #[serde(skip)]
    pub di: usize,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Mem {
    pub tick: u64,
    pub a: u8,
    pub b: u8,
    pub kind: u8,
    pub topic: u8,
    pub delta: i16,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct LogEntry {
    pub tick: u64,
    pub kind: i32,
    pub a: i32,
    pub b: i32,
    pub c: i32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug)]
pub enum Cmd {
    Queue { sim: u8, obj: u32, inter: u16 },
    Social { sim: u8, target: u8, kind: u8 },
    Move { sim: u8, x: u8, y: u8 },
    CancelCur { sim: u8 },
    CancelAt { sim: u8, idx: u8 },
    ClearQueue { sim: u8 },
    Place { def: u16, x: i32, y: i32, rot: u8 },
    Sell { obj: u32 },
    SetEdge { x: i32, y: i32, horiz: bool, val: u8 },
    SetFloor { x: i32, y: i32, floor: u8 },
    SetAutonomy { on: bool },
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct World {
    pub seed: u64,
    pub rng: u64,
    pub tick: u64,
    pub funds: i64,
    pub autonomy: bool,
    pub floors: Vec<u8>,
    pub hwall: Vec<u8>,
    pub vwall: Vec<u8>,
    pub objects: Vec<Object>,
    pub next_obj: u32,
    pub sims: Vec<Sim>,
    /// Pair table: [friendship, romance] for each (a<b), indexed by pair_idx.
    pub rel: Vec<[i16; 2]>,
    pub mem: Vec<Mem>,
    pub log: Vec<LogEntry>,
    pub cmd_log: Vec<(u64, Cmd)>,
    /// True once the replay log filled up and stopped recording.
    #[serde(default)]
    pub cmd_log_truncated: bool,
    pub layout_ver: u32,
    #[serde(skip)]
    pub occ: Vec<i16>,
    #[serde(skip)]
    pub events: Vec<[i32; 4]>,
    #[serde(skip)]
    pub pending: Vec<Cmd>,
}

pub fn level_of(xp_milli: i32) -> (u8, i32) {
    let mut xp = xp_milli / 1000;
    let mut l = 0u8;
    loop {
        let need = 30 + 15 * l as i32;
        if l >= 10 {
            return (10, 100);
        }
        if xp >= need {
            xp -= need;
            l += 1;
        } else {
            return (l, xp * 100 / need);
        }
    }
}

pub fn pair_idx(n: usize, a: usize, b: usize) -> usize {
    let (a, b) = if a < b { (a, b) } else { (b, a) };
    a * n + b
}

impl World {
    pub fn new(seed: u64, d: &Defs) -> World {
        let mut w = World {
            seed,
            rng: seed ^ 0x5DEECE66D,
            tick: 0,
            funds: 8000,
            autonomy: true,
            floors: vec![0; 1024],
            hwall: vec![0; (N * (N + 1)) as usize],
            vwall: vec![0; (N * (N + 1)) as usize],
            objects: vec![],
            next_obj: 1,
            sims: vec![],
            rel: vec![],
            mem: vec![],
            log: vec![],
            cmd_log: vec![],
            cmd_log_truncated: false,
            layout_ver: 1,
            occ: vec![],
            events: vec![],
            pending: vec![],
        };
        w.build_starter(d);
        let n = d.household.len();
        w.rel = vec![[0, 0]; n * n];
        for (i, st) in d.household.iter().enumerate() {
            let mut s = Sim {
                name: st.name.clone(),
                color: st.color.clone(),
                traits: st.traits.clone(),
                decay: BASE_DECAY,
                xp: vec![0; d.skills.len()],
                job: st.job.as_ref().map(|j| JobState { id: j.clone(), level: 0, days: 0 }),
                ..Default::default()
            };
            for t in &st.traits {
                if let Some(td) = d.traits.iter().find(|x| &x.id == t) {
                    for (k, pct) in &td.decay {
                        if let Some(ni) = need_idx(k) {
                            s.decay[ni] = s.decay[ni] * pct / 100;
                        }
                    }
                    if let Some(sk) = td.likes.as_ref().and_then(|l| d.skill_idx(l)) {
                        s.likes.push(sk);
                    }
                }
            }
            let (tx, ty) = (8 + (i as i32 % 4) * 2, 9 + (i as i32 / 4) * 2);
            s.tx = tx as u8;
            s.ty = ty as u8;
            s.x = tx * 1000 + 500;
            s.y = ty * 1000 + 500;
            for k in 0..8 {
                s.needs[k] = 55_000 + (w.next_rand() % 30_000) as i32;
            }
            s.needs[COMFORT] = 70_000;
            s.needs[ROOM] = 60_000;
            s.cd = 5 + i as u32 * 7;
            w.sims.push(s);
        }
        w
    }

    fn build_starter(&mut self, d: &Defs) {
        let set_h = |w: &mut World, x: i32, y: i32, v: u8| w.hwall[(y * N + x) as usize] = v;
        let set_v = |w: &mut World, x: i32, y: i32, v: u8| w.vwall[(y * (N + 1) + x) as usize] = v;
        for x in 6..22 {
            set_h(self, x, 6, EDGE_WALL);
            set_h(self, x, 20, EDGE_WALL);
        }
        for y in 6..20 {
            set_v(self, 6, y, EDGE_WALL);
            set_v(self, 22, y, EDGE_WALL);
            set_v(self, 14, y, EDGE_WALL);
        }
        for x in 14..22 {
            set_h(self, x, 13, EDGE_WALL);
        }
        set_h(self, 10, 20, EDGE_DOOR);
        set_v(self, 14, 9, EDGE_DOOR);
        set_v(self, 14, 16, EDGE_DOOR);
        for x in [8, 11, 17, 20] {
            set_h(self, x, 6, EDGE_WINDOW);
        }
        set_v(self, 6, 12, EDGE_WINDOW);
        set_v(self, 22, 9, EDGE_WINDOW);
        set_v(self, 22, 16, EDGE_WINDOW);
        set_h(self, 18, 20, EDGE_WINDOW);
        for y in 6..20 {
            for x in 6..22 {
                let f = if x < 14 { 1 } else if y < 13 { 3 } else { 2 };
                self.floors[(y * N + x) as usize] = f;
            }
        }
        for y in 20..32 {
            self.floors[(y * N + 10) as usize] = 4;
        }
        for x in 8..14 {
            self.floors[(31 * N + x) as usize] = 4;
        }
        let items: &[(&str, i32, i32, u8)] = &[
            ("fridge", 7, 7, 0), ("stove", 8, 7, 0), ("sink", 9, 7, 0), ("bookshelf", 12, 7, 0),
            ("plant", 7, 19, 0), ("lamp", 13, 19, 0), ("sofa", 8, 16, 0), ("tv", 8, 18, 2),
            ("armchair", 12, 16, 0), ("chess", 11, 12, 0), ("phone", 6, 10, 3), ("computer", 12, 10, 1),
            ("easel", 7, 12, 0), ("mirror", 6, 15, 3), ("stereo", 13, 14, 1), ("workbench", 11, 18, 2),
            ("bed", 15, 7, 0), ("bed", 17, 7, 0), ("bed", 19, 7, 0), ("bed", 21, 7, 0),
            ("lamp", 14, 12, 0), ("bathtub", 15, 14, 0), ("sink", 17, 14, 0), ("shower", 18, 14, 0),
            ("toilet", 20, 14, 0), ("toilet", 21, 14, 0), ("plant", 21, 19, 0),
        ];
        for (id, x, y, rot) in items {
            if let Some(di) = d.obj_idx(id) {
                self.objects.push(Object { id: self.next_obj, def: id.to_string(), x: *x, y: *y, rot: *rot, user: None, di });
                self.next_obj += 1;
            }
        }
        self.relink(d);
    }

    /// Rebuild caches after load. Callers validate first (see `validate`), so
    /// no object definition is missing here; the retain is a safety net only.
    pub fn relink(&mut self, d: &Defs) {
        self.objects.retain_mut(|o| match d.obj_idx(&o.def) {
            Some(i) => {
                o.di = i;
                true
            }
            None => false,
        });
        for s in self.sims.iter_mut() {
            s.xp.resize(d.skills.len(), 0);
        }
        self.rebuild_occ(d);
    }

    /// Structural validation of a loaded world against the active defs.
    /// Runs before `relink`; anything the tick/snapshot code indexes unchecked
    /// is range-checked here so a corrupt or crafted save returns an error
    /// instead of aborting the WASM module (panic = "abort").
    pub fn validate(&self, d: &Defs) -> Result<(), String> {
        let bad = |what: &str| Err(format!("invalid save: {what}"));
        let n = self.sims.len();
        if n == 0 || n > u8::MAX as usize {
            return bad("sim count out of range");
        }
        if self.floors.len() != (N * N) as usize
            || self.hwall.len() != (N * (N + 1)) as usize
            || self.vwall.len() != (N * (N + 1)) as usize
        {
            return bad("lot arrays have wrong length");
        }
        if self.floors.iter().any(|f| *f as usize >= d.floors.len()) {
            return bad("floor index out of range");
        }
        if self.hwall.iter().chain(self.vwall.iter()).any(|e| *e > EDGE_WINDOW) {
            return bad("wall edge value out of range");
        }
        if self.rel.len() != n * n {
            return bad("relationship table has wrong length");
        }
        if self.rel.iter().flatten().any(|v| !(-100..=100).contains(v)) {
            return bad("relationship value out of range");
        }
        if self.next_obj == 0 {
            return bad("next_obj is zero");
        }
        // Objects: unique ids below next_obj, known def, in bounds, no overlap.
        let mut occ = vec![-1i16; (N * N) as usize];
        for (i, o) in self.objects.iter().enumerate() {
            if o.id == 0 || o.id >= self.next_obj {
                return bad("object id out of range");
            }
            if self.objects[..i].iter().any(|p| p.id == o.id) {
                return bad("duplicate object id");
            }
            let Some(di) = d.obj_idx(&o.def) else {
                return bad("object definition not in active defs");
            };
            if o.rot >= 4 {
                return bad("object rotation out of range");
            }
            if o.user.is_some_and(|u| u as usize >= n) {
                return bad("object user out of range");
            }
            let def = &d.objects[di];
            let (w, h) = if o.rot % 2 == 0 { (def.w, def.h) } else { (def.h, def.w) };
            if w < 1 || h < 1 || !inb(o.x, o.y) || !inb(o.x + w - 1, o.y + h - 1) {
                return bad("object out of bounds");
            }
            for yy in o.y..o.y + h {
                for xx in o.x..o.x + w {
                    let cell = &mut occ[(yy * N + xx) as usize];
                    if *cell >= 0 {
                        return bad("objects overlap");
                    }
                    *cell = i as i16;
                }
            }
        }
        let act_ok = |a: &Act, self_idx: usize| -> bool {
            match *a {
                Act::Obj { obj, inter } => self
                    .obj_index(obj)
                    .and_then(|oi| d.obj_idx(&self.objects[oi].def))
                    .is_some_and(|di| (inter as usize) < d.objects[di].interactions.len()),
                // Social kinds are 0..=4; anything else would index past
                // the JS speech lines when EV_SPEAK fires.
                Act::Social { target, kind } => {
                    (target as usize) < n && target as usize != self_idx && kind <= 4
                }
                Act::Move { x, y } => inb(x as i32, y as i32),
                Act::Work | Act::PassOut => true,
            }
        };
        for (i, s) in self.sims.iter().enumerate() {
            if s.tx as i32 >= N || s.ty as i32 >= N || s.face >= 8 {
                return bad("sim position/facing out of range");
            }
            if !(0..N * 1000).contains(&s.x) || !(0..N * 1000).contains(&s.y) {
                return bad("sim coordinates out of range");
            }
            if s.decay.iter().any(|v| !(0..=10_000).contains(v)) {
                return bad("need decay out of range");
            }
            if s.needs.iter().any(|v| !(0..=100_000).contains(v)) {
                return bad("need value out of range");
            }
            if s.xp.len() != d.skills.len() || s.xp.iter().any(|v| *v < 0) {
                return bad("skill xp out of range");
            }
            if s.likes.iter().any(|k| *k >= d.skills.len()) {
                return bad("liked skill out of range");
            }
            if s.traits.iter().any(|t| !d.traits.iter().any(|td| &td.id == t)) {
                return bad("trait not in active defs");
            }
            if let Some(j) = &s.job {
                match d.job(&j.id) {
                    Some(jd) if (j.level as usize) < jd.levels.len() => {}
                    _ => return bad("job not in active defs or level out of range"),
                }
            }
            if s.buffs.iter().any(|(b, left)| *b as usize >= d.buffs.len() || *left == 0) {
                return bad("buff index/timer out of range");
            }
            if s.queue.len() > QUEUE_MAX || s.queue.iter().any(|a| !act_ok(a, i)) {
                return bad("queued action out of range");
            }
            if let Some(c) = &s.cur {
                if c.phase > 1 || c.left > c.total || !act_ok(&c.act, i) {
                    return bad("current action out of range");
                }
                if c.goal.0 as i32 >= N || c.goal.1 as i32 >= N {
                    return bad("action goal out of range");
                }
            }
            if s.path.iter().any(|(x, y)| *x as i32 >= N || *y as i32 >= N) {
                return bad("path tile out of range");
            }
            // Recent keys are object_index * 64 + interaction_index, which
            // is ambiguous once a mod gives an object 64+ interactions, so
            // accept a key if any (object, interaction) pair encodes to it
            // rather than decoding it back strictly.
            if s.recent.iter().any(|(k, _)| {
                !d.objects.iter().enumerate().any(|(di, o)| {
                    *k >= di as u32 * 64 && (*k - di as u32 * 64) < o.interactions.len() as u32
                })
            }) {
                return bad("recent-action key out of range");
            }
        }
        if self.mem.iter().any(|m| m.a as usize >= n || m.b as usize >= n) {
            return bad("memory sim index out of range");
        }
        // Replay log: ticks monotonic and not from the future; command
        // operands in range for the active defs.
        let mut prev = 0u64;
        for (at, c) in &self.cmd_log {
            if *at < prev || *at > self.tick + 1 {
                return bad("command log tick out of range");
            }
            prev = *at;
            // Operands are not range-checked here: rejected commands are
            // logged too, and apply() re-checks every operand on replay.
            let _ = c;
        }
        if self.cmd_log.len() > CMD_LOG_MAX {
            return bad("command log too long");
        }
        Ok(())
    }

    /// Hash of the canonical world state, for determinism checks in-browser
    /// and across renderers. Excludes layout_ver (bumped on load), pending
    /// commands and undrained events, so the same state hashes identically
    /// before save, after load, and after replay.
    pub fn state_hash(&self) -> u64 {
        let mut w = self.clone();
        w.layout_ver = 0;
        w.pending.clear();
        w.events.clear();
        w.occ.clear();
        let bytes = serde_json::to_vec(&w).unwrap_or_default();
        crate::defs::fingerprint(&bytes)
    }

    pub fn dims(&self, d: &Defs, o: &Object) -> (i32, i32) {
        let def = &d.objects[o.di];
        if o.rot % 2 == 0 { (def.w, def.h) } else { (def.h, def.w) }
    }

    fn rebuild_occ(&mut self, d: &Defs) {
        let mut occ = vec![-1i16; 1024];
        for (i, o) in self.objects.iter().enumerate() {
            let (w, h) = self.dims(d, o);
            for yy in o.y..o.y + h {
                for xx in o.x..o.x + w {
                    if inb(xx, yy) {
                        occ[(yy * N + xx) as usize] = i as i16;
                    }
                }
            }
        }
        self.occ = occ;
    }

    pub fn grid(&self) -> Grid<'_> {
        Grid { hwall: &self.hwall, vwall: &self.vwall, occ: &self.occ }
    }

    pub fn next_rand(&mut self) -> u64 {
        self.rng = self.rng.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.rng;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn rnd(&mut self, n: u32) -> u32 {
        (self.next_rand() % n.max(1) as u64) as u32
    }

    pub fn push_cmd(&mut self, c: Cmd) {
        self.pending.push(c);
    }
    fn ev(&mut self, k: i32, a: i32, b: i32, c: i32) {
        if self.events.len() < 512 {
            self.events.push([k, a, b, c]);
        }
        if matches!(k, EV_STUCK | EV_REJECT | EV_BILL | EV_PAY | EV_PROMOTE | EV_ACCIDENT | EV_PASSOUT | EV_LEVELUP) {
            self.log.push(LogEntry { tick: self.tick, kind: k, a, b, c });
            if self.log.len() > 300 {
                self.log.remove(0);
            }
        }
    }

    pub fn minute_abs(&self) -> u64 {
        START_MIN + self.tick / TPM
    }
    pub fn minute_of_day(&self) -> u32 {
        (self.minute_abs() % 1440) as u32
    }
    pub fn day(&self) -> u32 {
        (self.minute_abs() / 1440) as u32
    }

    pub fn mood(&self, d: &Defs, s: &Sim) -> i32 {
        let sum: i64 = s.needs.iter().zip(MOOD_W.iter()).map(|(n, w)| *n as i64 * w).sum();
        let mut m = (sum / 100_000) as i32;
        for (b, _) in &s.buffs {
            // Validated on load; get() keeps a stray index from aborting WASM.
            if let Some(bd) = d.buffs.get(*b as usize) {
                m += bd.mood;
            }
        }
        if self.funds < 0 {
            m -= 8;
        }
        m.clamp(0, 100)
    }

    pub fn skill_level(&self, s: &Sim, k: usize) -> u8 {
        level_of(s.xp[k]).0
    }

    fn add_buff(&mut self, d: &Defs, si: usize, s: &mut Sim, b: usize) {
        let t = d.buffs[b].minutes * TPM as u32;
        if let Some(e) = s.buffs.iter_mut().find(|e| e.0 as usize == b) {
            e.1 = t;
        } else {
            s.buffs.push((b as u16, t));
            self.ev(EV_BUFF, si as i32, b as i32, 0);
        }
    }
    fn buff_named(&mut self, d: &Defs, si: usize, s: &mut Sim, id: &str) {
        if let Some(b) = d.buff_idx(id) {
            self.add_buff(d, si, s, b);
        }
    }

    // ---------- main tick ----------
    pub fn tick(&mut self, d: &Defs) {
        self.tick += 1;
        let _ = self.next_rand();
        self.flush_at(d, self.tick);
        if self.tick % TPM == 0 {
            self.on_minute(d);
        }
        for i in 0..self.sims.len() {
            let mut s = std::mem::take(&mut self.sims[i]);
            self.step_sim(d, i, &mut s);
            self.sims[i] = s;
        }
    }

    /// Apply pending commands between ticks; they are logged as belonging to the next tick.
    pub fn flush(&mut self, d: &Defs) {
        self.flush_at(d, self.tick + 1);
    }

    fn flush_at(&mut self, d: &Defs, at: u64) {
        for c in std::mem::take(&mut self.pending) {
            if self.cmd_log.len() < CMD_LOG_MAX {
                self.cmd_log.push((at, c));
            } else if !self.cmd_log_truncated {
                self.cmd_log_truncated = true;
                self.ev(EV_CMDLOG_FULL, CMD_LOG_MAX as i32, 0, 0);
            }
            self.apply(d, c);
        }
    }

    fn on_minute(&mut self, d: &Defs) {
        let m = self.minute_of_day();
        let dow = self.day() % 7;
        if m == 0 {
            let day = self.day();
            self.ev(EV_NEWDAY, day as i32, 0, 0);
            for r in self.rel.iter_mut() {
                for v in r.iter_mut() {
                    if v.abs() > 10 {
                        *v -= v.signum();
                    }
                }
            }
        }
        if dow == 6 && m == 12 * 60 {
            let floors = self.floors.iter().filter(|f| **f != 0).count() as i64;
            let amt = 80 + self.objects.len() as i64 * 6 + floors / 4;
            self.funds -= amt;
            self.ev(EV_BILL, amt as i32, 0, 0);
        }
        for i in 0..self.sims.len() {
            let Some(js) = self.sims[i].job.clone() else { continue };
            let Some(job) = d.job(&js.id) else { continue };
            let leave = (job.start * 60).saturating_sub(45);
            if m == leave && dow < job.days && self.sims[i].away.is_none() {
                let mut s = std::mem::take(&mut self.sims[i]);
                self.cancel_cur(&mut s, i);
                s.queue.clear();
                self.begin(d, i, &mut s, Act::Work, false);
                self.sims[i] = s;
            }
        }
    }

    // ---------- commands ----------
    fn apply(&mut self, d: &Defs, c: Cmd) {
        let ns = self.sims.len();
        match c {
            Cmd::Queue { sim, obj, inter } => {
                let si = sim as usize;
                if si >= ns {
                    return;
                }
                let Some(oi) = self.obj_index(obj) else { return self.ev(EV_REJECT, si as i32, REJ_UNREACHABLE, 0) };
                if let Err(r) = self.check(d, &self.sims[si], oi, inter as usize, false) {
                    return self.ev(EV_REJECT, si as i32, r, 0);
                }
                self.player_queue(si, Act::Obj { obj, inter });
            }
            Cmd::Social { sim, target, kind } => {
                if (sim as usize) < ns && (target as usize) < ns && sim != target && kind <= 4 {
                    self.player_queue(sim as usize, Act::Social { target, kind });
                }
            }
            Cmd::Move { sim, x, y } => {
                let si = sim as usize;
                if si < ns && inb(x as i32, y as i32) {
                    if !self.grid().free(x as i32, y as i32) {
                        return self.ev(EV_REJECT, si as i32, REJ_BLOCKED, 0);
                    }
                    self.player_queue(si, Act::Move { x, y });
                }
            }
            Cmd::CancelCur { sim } => {
                if (sim as usize) < ns {
                    let mut s = std::mem::take(&mut self.sims[sim as usize]);
                    if !matches!(s.cur.map(|c| c.act), Some(Act::Work) | Some(Act::PassOut)) {
                        self.cancel_cur(&mut s, sim as usize);
                    }
                    self.sims[sim as usize] = s;
                }
            }
            Cmd::CancelAt { sim, idx } => {
                if let Some(s) = self.sims.get_mut(sim as usize) {
                    if (idx as usize) < s.queue.len() {
                        s.queue.remove(idx as usize);
                    }
                }
            }
            Cmd::ClearQueue { sim } => {
                if let Some(s) = self.sims.get_mut(sim as usize) {
                    s.queue.clear();
                }
            }
            Cmd::SetAutonomy { on } => self.autonomy = on,
            Cmd::Place { def, x, y, rot } => self.place(d, def as usize, x, y, rot % 4),
            Cmd::Sell { obj } => self.sell(d, obj),
            Cmd::SetEdge { x, y, horiz, val } => {
                let (idx, ok) = if horiz {
                    ((y * N + x) as usize, x >= 0 && x < N && y >= 0 && y <= N)
                } else {
                    ((y * (N + 1) + x) as usize, x >= 0 && x <= N && y >= 0 && y < N)
                };
                if !ok || val > 3 {
                    return;
                }
                let cur = if horiz { self.hwall[idx] } else { self.vwall[idx] };
                let cost = if val == cur { return } else {
                    match val { 1 => d.build.wall, 2 => d.build.door, 3 => d.build.window, _ => 0 }
                };
                if self.funds < cost as i64 {
                    return self.ev(EV_REJECT, -1, REJ_FUNDS, 0);
                }
                self.funds -= cost as i64;
                if horiz { self.hwall[idx] = val } else { self.vwall[idx] = val }
                self.layout_ver += 1;
                self.ev(EV_BUILD, 2, 0, 0);
            }
            Cmd::SetFloor { x, y, floor } => {
                if !inb(x, y) || floor as usize >= d.floors.len() {
                    return;
                }
                let i = (y * N + x) as usize;
                if self.floors[i] == floor {
                    return;
                }
                let cost = d.floors[floor as usize].price as i64;
                if self.funds < cost {
                    return self.ev(EV_REJECT, -1, REJ_FUNDS, 0);
                }
                self.funds -= cost;
                self.floors[i] = floor;
                self.layout_ver += 1;
                self.ev(EV_BUILD, 3, 0, 0);
            }
        }
    }

    fn player_queue(&mut self, si: usize, a: Act) {
        let mut s = std::mem::take(&mut self.sims[si]);
        if s.away.is_none() {
            if let Some(c) = s.cur {
                if c.auto && !matches!(c.act, Act::Work | Act::PassOut) {
                    self.cancel_cur(&mut s, si);
                }
            }
            if s.queue.len() < QUEUE_MAX {
                s.queue.push(a);
            }
        }
        self.sims[si] = s;
    }

    fn place(&mut self, d: &Defs, di: usize, x: i32, y: i32, rot: u8) {
        let Some(def) = d.objects.get(di) else { return };
        let (w, h) = if rot % 2 == 0 { (def.w, def.h) } else { (def.h, def.w) };
        if !inb(x, y) || !inb(x + w - 1, y + h - 1) {
            return self.ev(EV_REJECT, -1, REJ_BLOCKED, 0);
        }
        for yy in y..y + h {
            for xx in x..x + w {
                if self.occ[(yy * N + xx) as usize] >= 0 || self.sims.iter().any(|s| s.away.is_none() && s.tx as i32 == xx && s.ty as i32 == yy) {
                    return self.ev(EV_REJECT, -1, REJ_BLOCKED, 0);
                }
            }
        }
        if self.funds < def.price as i64 {
            return self.ev(EV_REJECT, -1, REJ_FUNDS, 0);
        }
        self.funds -= def.price as i64;
        self.objects.push(Object { id: self.next_obj, def: def.id.clone(), x, y, rot, user: None, di });
        self.next_obj += 1;
        self.rebuild_occ(d);
        self.layout_ver += 1;
        self.ev(EV_BUILD, 1, di as i32, 0);
    }

    fn sell(&mut self, d: &Defs, id: u32) {
        let Some(oi) = self.obj_index(id) else { return };
        for i in 0..self.sims.len() {
            let mut s = std::mem::take(&mut self.sims[i]);
            if matches!(s.cur.map(|c| c.act), Some(Act::Obj { obj, .. }) if obj == id) {
                self.cancel_cur(&mut s, i);
            }
            s.queue.retain(|a| !matches!(a, Act::Obj { obj, .. } if *obj == id));
            self.sims[i] = s;
        }
        let price = d.objects[self.objects[oi].di].price;
        self.funds += (price / 2) as i64;
        self.objects.remove(oi);
        self.rebuild_occ(d);
        self.layout_ver += 1;
        self.ev(EV_BUILD, 4, 0, 0);
    }

    pub fn obj_index(&self, id: u32) -> Option<usize> {
        self.objects.iter().position(|o| o.id == id)
    }

    /// Precondition check for an interaction. `auto` also enforces "is it needed".
    pub fn check(&self, d: &Defs, s: &Sim, oi: usize, ii: usize, auto: bool) -> Result<(), i32> {
        let o = &self.objects[oi];
        let it = d.objects[o.di].interactions.get(ii).ok_or(REJ_UNAVAILABLE)?;
        for (k, lv) in &it.r.min_skill {
            if self.skill_level(s, *k) < *lv {
                return Err(REJ_SKILL);
            }
        }
        if self.funds < it.cost as i64 {
            return Err(REJ_FUNDS);
        }
        if auto {
            for (k, mx) in &it.r.max_need {
                if s.needs[*k] > *mx {
                    return Err(REJ_NOTNEEDED);
                }
            }
        }
        Ok(())
    }

    // ---------- action lifecycle ----------
    fn release(&mut self, id: u32, sim: usize) {
        if let Some(o) = self.objects.iter_mut().find(|o| o.id == id) {
            if o.user == Some(sim as u8) {
                o.user = None;
            }
        }
    }

    fn cancel_cur(&mut self, s: &mut Sim, si: usize) {
        if let Some(c) = s.cur.take() {
            match c.act {
                Act::Obj { obj, .. } => self.release(obj, si),
                Act::Social { target, .. } if !c.passive => {
                    if let Some(t) = self.sims.get_mut(target as usize) {
                        if matches!(t.cur, Some(Cur { passive: true, .. })) {
                            t.cur = None;
                        }
                    }
                }
                _ => {}
            }
        }
        s.path.clear();
        s.stuck = 0;
    }

    fn tile_goals(&self, d: &Defs, act: Act, s: &Sim) -> Vec<(i32, i32)> {
        let g = self.grid();
        match act {
            Act::Obj { obj, .. } => {
                let Some(oi) = self.obj_index(obj) else { return vec![] };
                let o = &self.objects[oi];
                let (w, h) = self.dims(d, o);
                let mut v: Vec<(i32, i32)> = vec![];
                let front = match o.rot % 4 {
                    0 => (o.x, o.y + h),
                    1 => (o.x - 1, o.y),
                    2 => (o.x, o.y - 1),
                    _ => (o.x + w, o.y),
                };
                for yy in o.y..o.y + h {
                    for xx in o.x..o.x + w {
                        for (dx, dy) in [(0, 1), (-1, 0), (0, -1), (1, 0)] {
                            let (nx, ny) = (xx + dx, yy + dy);
                            let inside = nx >= o.x && nx < o.x + w && ny >= o.y && ny < o.y + h;
                            if !inside && g.free(nx, ny) && g.edge_ok(nx, ny, -dx, -dy) && !v.contains(&(nx, ny)) {
                                v.push((nx, ny));
                            }
                        }
                    }
                }
                if let Some(p) = v.iter().position(|t| *t == front) {
                    v.swap(0, p);
                }
                v
            }
            Act::Move { x, y } => vec![(x as i32, y as i32)],
            Act::Work => vec![CURB],
            Act::Social { target, .. } => {
                let Some(t) = self.sims.get(target as usize) else { return vec![] };
                let (tx, ty) = (t.tx as i32, t.ty as i32);
                let mut v = vec![];
                for (dx, dy) in DIRS {
                    let (nx, ny) = (tx + dx, ty + dy);
                    if g.free(nx, ny) && g.step_ok(nx, ny, -dx, -dy) {
                        v.push((nx, ny));
                    }
                }
                let _ = s;
                v
            }
            Act::PassOut => vec![],
        }
    }

    fn plan(&self, d: &Defs, act: Act, s: &Sim) -> Option<Vec<(u8, u8)>> {
        let goals = self.tile_goals(d, act, s);
        let start = (s.tx as i32, s.ty as i32);
        let g = self.grid();
        if let (Act::Obj { .. }, Some(first)) = (act, goals.first()) {
            if let Some(p) = astar(&g, start, &[*first]) {
                return Some(p);
            }
        }
        astar(&g, start, &goals)
    }

    fn begin(&mut self, d: &Defs, si: usize, s: &mut Sim, act: Act, auto: bool) -> bool {
        let mut cur = Cur { act, phase: 0, left: 0, total: 0, auto, passive: false, goal: (s.tx, s.ty) };
        match act {
            Act::PassOut => {
                cur.phase = 1;
                cur.left = 150;
                cur.total = 150;
                s.cur = Some(cur);
                return true;
            }
            Act::Obj { obj, inter } => {
                let Some(oi) = self.obj_index(obj) else {
                    self.ev(EV_REJECT, si as i32, REJ_UNREACHABLE, 0);
                    return false;
                };
                if self.objects[oi].user.is_some_and(|u| u as usize != si) {
                    self.ev(EV_REJECT, si as i32, REJ_BUSY, 0);
                    return false;
                }
                if let Err(r) = self.check(d, s, oi, inter as usize, false) {
                    self.ev(EV_REJECT, si as i32, r, 0);
                    return false;
                }
                self.objects[oi].user = Some(si as u8);
            }
            Act::Social { target, .. } => {
                let t = self.sims.get(target as usize);
                if t.is_none_or(|t| t.away.is_some()) {
                    self.ev(EV_REJECT, si as i32, REJ_UNAVAILABLE, 0);
                    return false;
                }
            }
            _ => {}
        }
        match self.plan(d, act, s) {
            None => {
                if let Act::Obj { obj, .. } = act {
                    self.release(obj, si);
                }
                self.ev(EV_REJECT, si as i32, REJ_UNREACHABLE, 0);
                false
            }
            Some(p) => {
                if let Some(g) = p.first() {
                    cur.goal = *g;
                }
                s.path = p;
                s.stuck = 0;
                s.cur = Some(cur);
                true
            }
        }
    }

    fn step_sim(&mut self, d: &Defs, i: usize, s: &mut Sim) {
        // Sleeping slows the body clock: most needs decay at 30%.
        let sleeping = matches!(s.cur, Some(Cur { act: Act::Obj { obj, inter }, phase: 1, .. })
            if self.obj_index(obj).is_some_and(|oi| d.objects[self.objects[oi].di].interactions[inter as usize].anim == "sleep"))
            || matches!(s.cur, Some(Cur { act: Act::PassOut, .. }));
        for k in 0..8 {
            let dec = if sleeping && k != ENERGY && k != COMFORT { s.decay[k] * 3 / 10 } else { s.decay[k] };
            s.needs[k] = (s.needs[k] - dec).max(0);
        }
        for b in s.buffs.iter_mut() {
            b.1 -= 1;
        }
        s.buffs.retain(|b| b.1 > 0);
        if let Some(a) = s.away {
            for k in 0..8 {
                s.needs[k] = s.needs[k].max(AWAY_FLOOR[k]);
            }
            if self.tick >= a.back {
                self.return_home(d, i, s, a);
            }
            return;
        }
        if (self.tick + i as u64) % 10 == 0 {
            self.update_room(d, s);
        }
        if s.needs[BLADDER] == 0 {
            s.needs[BLADDER] = 40_000;
            s.needs[HYGIENE] = (s.needs[HYGIENE] - 25_000).max(0);
            self.ev(EV_ACCIDENT, i as i32, 0, 0);
            self.buff_named(d, i, s, "embarrassed");
        }
        if s.needs[ENERGY] == 0 && !matches!(s.cur.map(|c| c.act), Some(Act::PassOut) | Some(Act::Work)) {
            self.cancel_cur(s, i);
            s.queue.clear();
            self.ev(EV_PASSOUT, i as i32, 0, 0);
            self.buff_named(d, i, s, "exhausted");
            self.begin(d, i, s, Act::PassOut, false);
        }
        if s.cur.is_none() {
            if !s.queue.is_empty() {
                let a = s.queue.remove(0);
                self.begin(d, i, s, a, false);
            } else if s.cd > 0 {
                s.cd -= 1;
            } else if self.autonomy {
                match self.decide(d, i, s) {
                    Some(a) => {
                        if !self.begin(d, i, s, a, true) {
                            s.cd = 10;
                        }
                    }
                    None => s.cd = 8 + self.rnd(12),
                }
            }
        }
        let Some(mut c) = s.cur else { return };
        if c.passive {
            let Act::Social { target: p, .. } = c.act else { return };
            let ok = self.sims.get(p as usize).is_some_and(|t| matches!(t.cur, Some(Cur { act: Act::Social { target, .. }, phase: 1, passive: false, .. }) if target as usize == i));
            if !ok {
                s.cur = None;
            }
            return;
        }
        if c.phase == 0 {
            match self.walk(d, i, s, &mut c) {
                Walk::Moving => s.cur = Some(c),
                Walk::Arrived => self.arrive(d, i, s, c),
                Walk::Cancelled => {}
            }
            return;
        }
        match c.act {
            Act::Obj { obj, inter } => self.do_obj(d, i, s, &mut c, obj, inter),
            Act::Social { target, kind } => self.do_social(d, i, s, &mut c, target, kind),
            Act::PassOut => {
                s.needs[ENERGY] = (s.needs[ENERGY] + 25_000 / 150).min(100_000);
                c.left -= 1;
                if c.left == 0 {
                    s.cur = None;
                } else {
                    s.cur = Some(c);
                }
            }
            _ => s.cur = None,
        }
    }

    fn update_room(&mut self, d: &Defs, s: &mut Sim) {
        let f = self.floors[(s.ty as i32 * N + s.tx as i32) as usize];
        let target = if f == 0 {
            50_000
        } else {
            let mut t = 40_000 + 8_000;
            for o in &self.objects {
                if (o.x - s.tx as i32).abs() + (o.y - s.ty as i32).abs() <= 6 {
                    t += d.objects[o.di].room * 1500;
                }
            }
            t.clamp(0, 100_000)
        };
        let diff = target - s.needs[ROOM];
        s.needs[ROOM] += diff.clamp(-120, 120);
    }

    fn return_home(&mut self, d: &Defs, i: usize, s: &mut Sim, a: Away) {
        s.away = None;
        s.tx = CURB.0 as u8;
        s.ty = CURB.1 as u8;
        s.x = CURB.0 * 1000 + 500;
        s.y = CURB.1 * 1000 + 500;
        s.cd = 5;
        let mood = self.mood(d, s) as i64;
        if let Some(js) = s.job.clone() {
            if let Some(job) = d.job(&js.id) {
                let lvl = (js.level as usize).min(job.levels.len() - 1);
                let mut pay = job.levels[lvl].wage as i64 * job.hours as i64 * (70 + mood * 60 / 100) / 100;
                if a.late {
                    pay = pay * 6 / 10;
                }
                self.funds += pay;
                self.ev(EV_PAY, i as i32, pay as i32, 0);
                let sk = d.skill_idx(&job.skill).unwrap_or(0);
                let before = level_of(s.xp[sk]).0;
                s.xp[sk] += job.xp_per_day * 1000;
                let after = level_of(s.xp[sk]).0;
                if after > before {
                    self.ev(EV_LEVELUP, i as i32, sk as i32, after as i32);
                }
                let mut j = js;
                j.days += 1;
                if (j.level as usize) + 1 < job.levels.len() && j.days >= 4 * (j.level as u32 + 1) && after >= job.levels[j.level as usize + 1].skill_level {
                    j.level += 1;
                    self.ev(EV_PROMOTE, i as i32, j.level as i32, 0);
                    self.buff_named(d, i, s, "promoted");
                    self.layout_ver += 1;
                }
                s.job = Some(j);
            }
        }
        if a.late {
            self.buff_named(d, i, s, "late");
        }
        self.ev(EV_HOME, i as i32, 0, 0);
    }

    // ---------- walking ----------
    fn walk(&mut self, d: &Defs, si: usize, s: &mut Sim, c: &mut Cur) -> Walk {
        // Arrived?
        let centered = s.x == s.tx as i32 * 1000 + 500 && s.y == s.ty as i32 * 1000 + 500;
        if s.path.is_empty() && centered {
            let here = (s.tx as i32, s.ty as i32);
            let at = match c.act {
                Act::Social { target, .. } => {
                    let t = &self.sims[target as usize];
                    let (dx, dy) = (t.tx as i32 - here.0, t.ty as i32 - here.1);
                    (dx == 0 && dy == 0) || (dx.abs() <= 1 && dy.abs() <= 1 && self.grid().edge_ok_any(here.0, here.1, dx, dy))
                }
                _ => self.tile_goals(d, c.act, s).contains(&here),
            };
            if at {
                return Walk::Arrived;
            }
            match self.plan(d, c.act, s) {
                Some(p) if !p.is_empty() => {
                    c.goal = *p.first().unwrap();
                    s.path = p;
                }
                Some(_) => return Walk::Arrived,
                None => s.stuck += 1,
            }
        }
        if let Act::Social { .. } = c.act {
            s.replan += 1;
            if s.replan >= 15 && centered {
                s.replan = 0;
                if let Some(p) = self.plan(d, c.act, s) {
                    s.path = p;
                }
            }
        }
        if let Some(&(nx, ny)) = s.path.last() {
            let (tx, ty) = (s.tx as i32, s.ty as i32);
            let (dx, dy) = (nx as i32 - tx, ny as i32 - ty);
            let moving_to_next = centered || (s.x != tx * 1000 + 500 || s.y != ty * 1000 + 500);
            if centered && !self.grid().step_ok(tx, ty, dx, dy) {
                // Path invalidated (object or wall placed). Replan from here.
                match self.plan(d, c.act, s) {
                    Some(p) => s.path = p,
                    None => {
                        s.path.clear();
                        s.stuck += 1;
                    }
                }
            } else if moving_to_next {
                let (px, py) = (nx as i32 * 1000 + 500, ny as i32 * 1000 + 500);
                let (ddx, ddy) = (px - s.x, py - s.y);
                let sp = if ddx != 0 && ddy != 0 { 177 } else { WALK };
                s.x += ddx.clamp(-sp, sp);
                s.y += ddy.clamp(-sp, sp);
                s.face = dir_of(dx, dy).unwrap_or(s.face);
                if s.x == px && s.y == py {
                    s.tx = nx;
                    s.ty = ny;
                    s.path.pop();
                    s.stuck = 0;
                }
            }
        }
        s.stuck += 1;
        if s.stuck >= 50 {
            // Stuck recovery: teleport to the goal after 5 seconds without progress, and log it.
            let goals = self.tile_goals(d, c.act, s);
            let g = goals.iter().copied().find(|g| *g == (c.goal.0 as i32, c.goal.1 as i32)).or(goals.first().copied());
            self.ev(EV_STUCK, si as i32, s.tx as i32, s.ty as i32);
            if let Some((gx, gy)) = g {
                s.tx = gx as u8;
                s.ty = gy as u8;
                s.x = gx * 1000 + 500;
                s.y = gy * 1000 + 500;
                s.path.clear();
                s.stuck = 0;
                return Walk::Arrived;
            }
            self.cancel_cur(s, si);
            return Walk::Cancelled;
        }
        Walk::Moving
    }

    fn arrive(&mut self, d: &Defs, si: usize, s: &mut Sim, c: Cur) {
        s.path.clear();
        s.stuck = 0;
        match c.act {
            Act::Obj { obj, inter } => {
                let Some(oi) = self.obj_index(obj) else {
                    s.cur = None;
                    return;
                };
                let o = &self.objects[oi];
                let (w, h) = self.dims(d, o);
                let cx = (s.tx as i32).clamp(o.x, o.x + w - 1);
                let cy = (s.ty as i32).clamp(o.y, o.y + h - 1);
                if let Some(f) = dir_of(cx - s.tx as i32, cy - s.ty as i32) {
                    s.face = f;
                }
                let cost = d.objects[o.di].interactions[inter as usize].cost;
                if self.funds < cost as i64 {
                    self.ev(EV_REJECT, si as i32, REJ_FUNDS, 0);
                    self.release(obj, si);
                    s.cur = None;
                    return;
                }
                self.funds -= cost as i64;
                let dur = d.objects[o.di].interactions[inter as usize].duration;
                s.cur = Some(Cur { phase: 1, left: dur, total: dur, ..c });
                self.ev(EV_START, si as i32, self.objects[oi].di as i32, inter as i32);
            }
            Act::Move { .. } => {
                s.cur = None;
                s.cd = 8 + self.rnd(25);
            }
            Act::Work => {
                let m = self.minute_of_day() as i64;
                let (start, hours) = s.job.as_ref().and_then(|j| d.job(&j.id)).map(|j| (j.start as i64 * 60, j.hours as i64)).unwrap_or((0, 8));
                let late = m > start && m < start + 240;
                let remaining = if late { (hours * 60 - (m - start)).max(60) } else { hours * 60 };
                s.away = Some(Away { back: self.tick + remaining as u64 * TPM, late });
                s.cur = None;
                s.queue.clear();
                self.ev(EV_LEAVE, si as i32, 0, 0);
            }
            Act::Social { target, kind } => {
                let ti = target as usize;
                let ok = self.sims.get(ti).is_some_and(|t| {
                    t.away.is_none() && t.cur.is_none_or(|tc| tc.auto && (tc.phase == 0 || matches!(tc.act, Act::Move { .. })) && !matches!(tc.act, Act::Work | Act::PassOut | Act::Social { .. }))
                });
                if !ok {
                    self.ev(EV_REJECT, si as i32, REJ_UNAVAILABLE, 0);
                    s.cur = None;
                    s.cd = 20;
                    return;
                }
                let mut t = std::mem::take(&mut self.sims[ti]);
                self.cancel_cur(&mut t, ti);
                t.path.clear();
                if let Some(f) = dir_of(s.tx as i32 - t.tx as i32, s.ty as i32 - t.ty as i32) {
                    t.face = f;
                }
                t.cur = Some(Cur { act: Act::Social { target: si as u8, kind }, phase: 1, left: 0, total: 0, auto: true, passive: true, goal: (t.tx, t.ty) });
                self.sims[ti] = t;
                if let Some(f) = dir_of(self.sims[ti].tx as i32 - s.tx as i32, self.sims[ti].ty as i32 - s.ty as i32) {
                    s.face = f;
                }
                s.cur = Some(Cur { phase: 1, left: 40, total: 40, ..c });
                let topic = self.rnd(6);
                self.ev(EV_SPEAK, si as i32, topic as i32, kind as i32);
            }
            Act::PassOut => {}
        }
    }

    // ---------- doing things ----------
    fn do_obj(&mut self, d: &Defs, si: usize, s: &mut Sim, c: &mut Cur, obj: u32, inter: u16) {
        let Some(oi) = self.obj_index(obj) else {
            s.cur = None;
            return;
        };
        let di = self.objects[oi].di;
        let def = &d.objects[di];
        let it = &def.interactions[inter as usize];
        let lvl = it.r.skill.map(|k| level_of(s.xp[k]).0 as i32).unwrap_or(0);
        for k in 0..8 {
            let mut v = it.r.rate[k];
            if v == 0 {
                continue;
            }
            if v > 0 {
                v = v * (100 + 4 * lvl) / 100;
                if k == COMFORT || k == ENERGY {
                    v = v * (70 + 6 * def.comfort) / 100;
                } else if k == FUN {
                    v = v * (70 + 6 * def.fun) / 100;
                }
            }
            s.needs[k] = (s.needs[k] + v).clamp(0, 100_000);
        }
        if let Some(sk) = it.r.skill {
            let before = level_of(s.xp[sk]).0;
            s.xp[sk] += it.r.xp_rate;
            let after = level_of(s.xp[sk]).0;
            if after > before {
                self.ev(EV_LEVELUP, si as i32, sk as i32, after as i32);
            }
        }
        c.left = c.left.saturating_sub(1);
        // Long activities (sleep) end early when the body demands a toilet break or food.
        let urgent = urgent_stop(s, it);
        let done = c.left == 0 || urgent || it.r.until.is_some_and(|k| s.needs[k] >= 98_000);
        if !done {
            s.cur = Some(*c);
            return;
        }
        if let Some(inc) = &it.income {
            let l = it.r.income_skill.map(|k| level_of(s.xp[k]).0 as i32).unwrap_or(0);
            let amt = inc.base + inc.per_level * l;
            self.funds += amt as i64;
            self.ev(EV_PAY, si as i32, amt, 1);
        }
        if let Some(b) = it.r.buff {
            self.add_buff(d, si, s, b);
        }
        if it.effect.as_deref() == Some("call") && self.sims.len() > 1 {
            let mut j = self.rnd(self.sims.len() as u32 - 1) as usize;
            if j >= si {
                j += 1;
            }
            let n = self.sims.len();
            let r = &mut self.rel[pair_idx(n, si, j)];
            r[0] = (r[0] + 3).min(100);
            self.mem.push(Mem { tick: self.tick, a: si as u8, b: j as u8, kind: 5, topic: 0, delta: 3 });
            s.needs[SOCIAL] = (s.needs[SOCIAL] + 15_000).min(100_000);
        }
        let key = di as u32 * 64 + inter as u32;
        s.recent.retain(|r| self.tick - r.1 < 600);
        s.recent.push((key, self.tick));
        self.ev(EV_DONE, si as i32, di as i32, inter as i32);
        self.release(obj, si);
        s.cur = None;
        s.cd = 3 + self.rnd(10);
    }

    fn do_social(&mut self, d: &Defs, si: usize, s: &mut Sim, c: &mut Cur, target: u8, kind: u8) {
        let ti = target as usize;
        s.needs[SOCIAL] = (s.needs[SOCIAL] + 625).min(100_000);
        if let Some(t) = self.sims.get_mut(ti) {
            t.needs[SOCIAL] = (t.needs[SOCIAL] + 625).min(100_000);
        }
        c.left = c.left.saturating_sub(1);
        if c.left > 0 {
            s.cur = Some(*c);
            return;
        }
        let n = self.sims.len();
        let pi = pair_idx(n, si, ti);
        let [fr, ro] = self.rel[pi];
        let cha = d.skill_idx("charisma").map(|k| level_of(s.xp[k]).0 as i32).unwrap_or(0);
        let roll = self.rnd(100) as i32;
        let (dfr, dro, good) = match kind {
            0 => (2 + (roll % 4) + cha / 3, 0, true),
            1 => if roll < 45 + cha * 4 { (5, 0, true) } else { (-1, 0, false) },
            2 => if fr >= 15 && roll < 30 + cha * 4 + fr as i32 / 4 { (2, 6, true) } else if fr >= 15 { (-2, -2, false) } else { (-4, -1, false) },
            3 => (4, if fr > 40 { 1 } else { 0 }, true),
            _ => (-7, if ro > 0 { -3 } else { 0 }, false),
        };
        self.rel[pi] = [(fr + dfr as i16).clamp(-100, 100), (ro + dro as i16).clamp(-100, 100)];
        let topic = (self.next_rand() % 6) as u8;
        self.mem.push(Mem { tick: self.tick, a: si as u8, b: ti as u8, kind, topic, delta: dfr as i16 });
        if self.mem.len() > 120 {
            self.mem.remove(0);
        }
        if kind == 1 && good {
            s.needs[FUN] = (s.needs[FUN] + 12_000).min(100_000);
            if let Some(t) = self.sims.get_mut(ti) {
                t.needs[FUN] = (t.needs[FUN] + 12_000).min(100_000);
            }
        }
        let bname = match (kind, good) {
            (2, true) => "flirty",
            (4, _) => "argument",
            (_, true) => "good_chat",
            _ => "",
        };
        if !bname.is_empty() {
            self.buff_named(d, si, s, bname);
            if let Some(mut t) = self.sims.get_mut(ti).map(std::mem::take) {
                self.buff_named(d, ti, &mut t, bname);
                self.sims[ti] = t;
            }
        }
        self.ev(EV_SOCIAL, si as i32, ti as i32, kind as i32 * 10 + good as i32);
        if let Some(t) = self.sims.get_mut(ti) {
            t.cur = None;
            t.cd = 10;
        }
        s.cur = None;
        s.cd = 15;
    }

    // ---------- autonomy (utility AI) ----------
    fn decide(&mut self, d: &Defs, si: usize, s: &Sim) -> Option<Act> {
        const W: [f32; 8] = [1.0, 1.1, 1.2, 0.7, 0.9, 0.9, 0.6, 0.3];
        let hour = self.minute_of_day() / 60;
        let night = !(6..22).contains(&hour);
        let dow = self.day() % 7;
        let near_shift = s.job.as_ref().and_then(|j| d.job(&j.id)).is_some_and(|job| {
            let leave = (job.start * 60).saturating_sub(45);
            let m = self.minute_of_day();
            dow < job.days && m < leave && leave - m < 150
        });
        let mut cands: Vec<(f32, Act)> = vec![];
        for (oi, o) in self.objects.iter().enumerate() {
            if o.user.is_some() {
                continue;
            }
            let def = &d.objects[o.di];
            let dist = ((o.x - s.tx as i32).abs() + (o.y - s.ty as i32).abs()) as f32;
            for (ii, it) in def.interactions.iter().enumerate() {
                if self.check(d, s, oi, ii, true).is_err() || (near_shift && it.duration > 600) || urgent_stop(s, it) {
                    continue;
                }
                let mut sc = 0.0f32;
                for k in 0..8 {
                    let mut pts = it.r.rate[k] as f32 * it.duration as f32 / 1000.0;
                    if pts > 0.0 && (k == COMFORT || k == ENERGY) {
                        pts *= (70 + 6 * def.comfort) as f32 / 100.0;
                    } else if pts > 0.0 && k == FUN {
                        pts *= (70 + 6 * def.fun) as f32 / 100.0;
                    }
                    let n = s.needs[k] as f32 / 1000.0;
                    let urg = ((100.0 - n) / 100.0).powi(2);
                    if pts > 0.0 {
                        sc += pts.min(100.0 - n) * urg * W[k];
                    } else {
                        sc += pts * 0.25 * W[k];
                    }
                }
                if night && it.r.rate[ENERGY] > 0 {
                    sc *= 1.5;
                }
                if let Some(k) = it.r.skill {
                    sc += it.xp * if s.likes.contains(&k) { 0.6 } else { 0.15 };
                }
                if let Some(inc) = &it.income {
                    sc += inc.base as f32 / if self.funds < 3000 { 6.0 } else { 25.0 };
                }
                if sc <= 0.0 {
                    continue;
                }
                sc -= dist * 0.12;
                let key = o.di as u32 * 64 + ii as u32;
                if s.recent.iter().any(|r| r.0 == key && self.tick - r.1 < 300) {
                    sc -= 15.0;
                }
                cands.push((sc, Act::Obj { obj: o.id, inter: ii as u16 }));
            }
        }
        let n = self.sims.len();
        for j in 0..n {
            if j == si {
                continue;
            }
            let t = &self.sims[j];
            let free = t.away.is_none() && t.cur.is_none_or(|c| c.auto && matches!(c.act, Act::Move { .. }));
            if !free || s.needs[SOCIAL] > 85_000 {
                continue;
            }
            let [fr, ro] = self.rel[pair_idx(n, si, j)];
            let urg = ((100.0 - s.needs[SOCIAL] as f32 / 1000.0) / 100.0).powi(2);
            let dist = ((t.tx as i32 - s.tx as i32).abs() + (t.ty as i32 - s.ty as i32).abs()) as f32;
            let sc = 40.0 * urg * 1.3 + fr as f32 / 12.0 - dist * 0.08 - if fr < -30 { 20.0 } else { 0.0 };
            if sc > 0.0 {
                cands.push((sc, Act::Social { target: j as u8, kind: 255 }));
            }
            let _ = ro;
        }
        for c in cands.iter_mut() {
            let noise = 0.92 + (self.next_rand() % 160) as f32 / 1000.0;
            c.0 *= noise;
        }
        cands.sort_by(|a, b| b.0.total_cmp(&a.0));
        for (sc, act) in cands.into_iter().take(6) {
            if sc < 4.0 {
                break;
            }
            let act = match act {
                Act::Social { target, .. } => {
                    let [fr, _] = self.rel[pair_idx(n, si, target as usize)];
                    let mood = self.mood(d, s);
                    let r = self.rnd(100);
                    let kind = if mood < 30 && r < 25 || fr < -20 && r < 30 {
                        4
                    } else if fr >= 15 && r < 25 {
                        2
                    } else if fr > 20 && r < 40 {
                        3
                    } else if r < 65 {
                        0
                    } else {
                        1
                    };
                    Act::Social { target, kind }
                }
                a => a,
            };
            if self.plan(d, act, s).is_some() {
                return Some(act);
            }
        }
        // Wander so Sims never stand frozen.
        for _ in 0..8 {
            let x = (s.tx as i32 + self.rnd(11) as i32 - 5).clamp(0, N - 1);
            let y = (s.ty as i32 + self.rnd(11) as i32 - 5).clamp(0, N - 1);
            if self.grid().free(x, y) && (x, y) != (s.tx as i32, s.ty as i32) {
                let a = Act::Move { x: x as u8, y: y as u8 };
                if self.plan(d, a, s).is_some() {
                    return Some(a);
                }
            }
        }
        None
    }
}

/// Long activities must not start (or keep going) while the body demands a toilet break or food.
fn urgent_stop(s: &Sim, it: &InterDef) -> bool {
    it.duration >= 300 && ((s.needs[BLADDER] < 8_000 && it.r.rate[BLADDER] <= 0) || (s.needs[HUNGER] < 4_000 && it.r.rate[HUNGER] <= 0))
}

enum Walk {
    Moving,
    Arrived,
    Cancelled,
}

pub fn dir_of(dx: i32, dy: i32) -> Option<u8> {
    DIRS.iter().position(|d| *d == (dx.signum(), dy.signum())).map(|i| i as u8)
}

trait EdgeAny {
    fn edge_ok_any(&self, x: i32, y: i32, dx: i32, dy: i32) -> bool;
}
impl EdgeAny for Grid<'_> {
    /// Edge check for any of the 8 directions (diagonals need both legs open).
    fn edge_ok_any(&self, x: i32, y: i32, dx: i32, dy: i32) -> bool {
        if dx != 0 && dy != 0 {
            self.edge_ok(x, y, dx, 0) && self.edge_ok(x, y, 0, dy) && self.edge_ok(x + dx, y, 0, dy) && self.edge_ok(x, y + dy, dx, 0)
        } else {
            self.edge_ok(x, y, dx, dy)
        }
    }
}
