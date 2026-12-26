//! Hearthsim core: a pure, deterministic state machine. No DOM, no wall clock.
//! Input = commands applied at tick boundaries. Output = snapshot arrays + events.
pub mod api;
pub mod defs;
pub mod path;
pub mod world;
