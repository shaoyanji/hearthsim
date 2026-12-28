//! Declarative content definitions (objects, interactions, jobs, traits, buffs).
//! Loaded from JSON so mods can replace `defs.json` without touching Rust.
use serde::Deserialize;
use std::collections::BTreeMap;

pub const NEEDS: [&str; 8] = ["hunger", "energy", "bladder", "hygiene", "fun", "social", "comfort", "room"];
pub fn need_idx(s: &str) -> Option<usize> {
    NEEDS.iter().position(|n| *n == s)
}

#[derive(Deserialize, Clone, Debug)]
pub struct FloorDef {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub price: i32,
    pub color: String,
}
#[derive(Deserialize, Clone, Debug)]
pub struct BuildPrices {
    pub wall: i32,
    pub door: i32,
    pub window: i32,
}
#[derive(Deserialize, Clone, Debug)]
pub struct BuffDef {
    pub id: String,
    pub name: String,
    pub mood: i32,
    pub minutes: u32,
}
#[derive(Deserialize, Clone, Debug)]
pub struct TraitDef {
    pub id: String,
    pub name: String,
    /// Decay multiplier in percent per need name (100 = normal).
    #[serde(default)]
    pub decay: BTreeMap<String, i32>,
    #[serde(default)]
    pub likes: Option<String>,
}
#[derive(Deserialize, Clone, Debug)]
pub struct JobLevel {
    pub title: String,
    pub wage: i32,
    #[serde(default)]
    pub skill_level: u8,
}
#[derive(Deserialize, Clone, Debug)]
pub struct JobDef {
    pub id: String,
    pub name: String,
    pub skill: String,
    /// Shift start hour (0-23), shift length in hours, workdays per week (Mon first).
    pub start: u32,
    pub hours: u32,
    pub days: u32,
    #[serde(default)]
    pub xp_per_day: i32,
    pub levels: Vec<JobLevel>,
}
#[derive(Deserialize, Clone, Debug)]
pub struct SimStart {
    pub name: String,
    pub color: String,
    pub traits: Vec<String>,
    #[serde(default)]
    pub job: Option<String>,
}
#[derive(Deserialize, Clone, Debug)]
pub struct Income {
    pub base: i32,
    #[serde(default)]
    pub skill: Option<String>,
    #[serde(default)]
    pub per_level: i32,
}

#[derive(Default, Clone, Debug)]
pub struct Resolved {
    /// Milli-points per tick for each need.
    pub rate: [i32; 8],
    pub skill: Option<usize>,
    /// Milli-xp per tick.
    pub xp_rate: i32,
    pub until: Option<usize>,
    pub min_skill: Vec<(usize, u8)>,
    pub max_need: Vec<(usize, i32)>,
    pub buff: Option<usize>,
    pub income_skill: Option<usize>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct InterDef {
    pub id: String,
    pub name: String,
    pub anim: String,
    #[serde(default)]
    pub sound: String,
    pub duration: u32,
    #[serde(default)]
    pub until: Option<String>,
    /// Total need change in points (0-100) over the full duration.
    #[serde(default)]
    pub needs: BTreeMap<String, f32>,
    #[serde(default)]
    pub skill: Option<String>,
    #[serde(default)]
    pub xp: f32,
    #[serde(default)]
    pub min_skill: BTreeMap<String, u8>,
    /// Interaction is only available while the need (in points) is at or below this value.
    #[serde(default)]
    pub max_need: BTreeMap<String, i32>,
    #[serde(default)]
    pub cost: i32,
    #[serde(default)]
    pub income: Option<Income>,
    #[serde(default)]
    pub buff: Option<String>,
    #[serde(default)]
    pub effect: Option<String>,
    #[serde(skip)]
    pub r: Resolved,
}

fn one() -> i32 {
    1
}
#[derive(Deserialize, Clone, Debug)]
pub struct ObjDef {
    pub id: String,
    pub name: String,
    pub price: i32,
    #[serde(default)]
    pub comfort: i32,
    #[serde(default)]
    pub fun: i32,
    #[serde(default)]
    pub room: i32,
    #[serde(default = "one")]
    pub w: i32,
    #[serde(default = "one")]
    pub h: i32,
    pub shape: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub interactions: Vec<InterDef>,
}

pub const SUPPORTED_DEFS_VERSION: u32 = 1;

/// FNV-1a 64 over bytes. A fingerprint for identity checks (defs, state),
/// not a cryptographic hash.
pub fn fingerprint(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

#[derive(Deserialize, Clone, Debug)]
pub struct Defs {
    pub version: u32,
    /// Fingerprint of the canonical defs JSON this was parsed from.
    /// Saves record it so a save made under different content is refused
    /// instead of silently dropping objects whose definitions vanished.
    #[serde(skip)]
    pub fingerprint: String,
    pub floors: Vec<FloorDef>,
    pub build: BuildPrices,
    pub buffs: Vec<BuffDef>,
    pub skills: Vec<String>,
    pub traits: Vec<TraitDef>,
    pub jobs: Vec<JobDef>,
    pub household: Vec<SimStart>,
    pub objects: Vec<ObjDef>,
}

pub const DEFAULT_DEFS: &str = include_str!("../../web/defs.json");

impl Defs {
    pub fn parse(json: &str) -> Result<Defs, String> {
        // Canonicalize through Value (object keys sort) so the fingerprint
        // depends on content, not whitespace or key order in the source file.
        let v: serde_json::Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
        let fp = format!("{:016x}", fingerprint(v.to_string().as_bytes()));
        let mut d: Defs = serde_json::from_value(v).map_err(|e| e.to_string())?;
        if d.version != SUPPORTED_DEFS_VERSION {
            return Err(format!(
                "unsupported defs version {} (expected {})",
                d.version, SUPPORTED_DEFS_VERSION
            ));
        }
        d.fingerprint = fp;
        d.resolve()?;
        Ok(d)
    }
    pub fn default_defs() -> Defs {
        Defs::parse(DEFAULT_DEFS).expect("embedded defs.json must parse")
    }
    pub fn skill_idx(&self, s: &str) -> Option<usize> {
        self.skills.iter().position(|k| k == s)
    }
    pub fn buff_idx(&self, s: &str) -> Option<usize> {
        self.buffs.iter().position(|b| b.id == s)
    }
    pub fn obj_idx(&self, s: &str) -> Option<usize> {
        self.objects.iter().position(|o| o.id == s)
    }
    pub fn job(&self, id: &str) -> Option<&JobDef> {
        self.jobs.iter().find(|j| j.id == id)
    }
    fn resolve(&mut self) -> Result<(), String> {
        if self.household.is_empty() || self.skills.is_empty() || self.floors.is_empty() {
            return Err("defs must define household, skills and floors".into());
        }
        if self.objects.iter().any(|o| o.w < 1 || o.h < 1) {
            return Err("object dimensions must be positive".into());
        }
        if self.buffs.iter().any(|b| b.minutes == 0) {
            return Err("buff minutes must be positive".into());
        }
        if self.jobs.iter().any(|j| j.levels.is_empty()) {
            return Err("job must define at least one level".into());
        }
        let skills = self.skills.clone();
        let buffs: Vec<String> = self.buffs.iter().map(|b| b.id.clone()).collect();
        let sk = |s: &str| skills.iter().position(|k| k == s).ok_or(format!("unknown skill {s}"));
        let nd = |s: &str| need_idx(s).ok_or(format!("unknown need {s}"));
        for o in self.objects.iter_mut() {
            for it in o.interactions.iter_mut() {
                if it.duration == 0 {
                    return Err(format!("{}.{} has zero duration", o.id, it.id));
                }
                let mut r = Resolved::default();
                for (k, v) in &it.needs {
                    r.rate[nd(k)?] = (v * 1000.0 / it.duration as f32) as i32;
                }
                if let Some(s) = &it.skill {
                    r.skill = Some(sk(s)?);
                    r.xp_rate = (it.xp * 1000.0 / it.duration as f32) as i32;
                }
                if let Some(u) = &it.until {
                    r.until = Some(nd(u)?);
                }
                for (k, v) in &it.min_skill {
                    r.min_skill.push((sk(k)?, *v));
                }
                for (k, v) in &it.max_need {
                    r.max_need.push((nd(k)?, *v * 1000));
                }
                if let Some(b) = &it.buff {
                    r.buff = Some(buffs.iter().position(|x| x == b).ok_or(format!("unknown buff {b}"))?);
                }
                if let Some(Income { skill: Some(s), .. }) = &it.income {
                    r.income_skill = Some(sk(s)?);
                }
                it.r = r;
            }
        }
        for j in &self.jobs {
            sk(&j.skill)?;
        }
        Ok(())
    }
}
