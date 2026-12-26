# Hearthsim

A browser-native life sim: one household of 4 Sims on a 32x32 lot. The simulation is Rust compiled to WASM
(deterministic 10 Hz tick, seeded RNG). The shell is plain JS and renders with **WebGPU**: an instanced, lit,
shadow-mapped, 4x MSAA orthographic 3D scene with lamp lights at night. Browsers without WebGPU fall back to the
Canvas2D isometric renderer automatically (force it with `?renderer=2d`). Menu shows which renderer is active.

## Play

The `main` branch is built and deployed to GitHub Pages by `.github/workflows/pages.yml`.

## Run locally

    ./scripts/build-wasm.sh              # builds web/sim.wasm (needs Rust; fetches wasm32 std if rustup can't)
    python3 -m http.server -d web        # open http://localhost:8000

## Test

    cargo test --release --manifest-path sim/Cargo.toml    # 12 sim tests (pathing, autonomy, save/load, replay, ...)
    node scripts/smoke.mjs                                 # headless wasm check
    PW_CORE=<path to playwright-core> CHROME=<chromium> node scripts/e2e.mjs              # browser e2e, WebGPU
    PW_CORE=... CHROME=... RENDERER=2d node scripts/e2e.mjs                                # browser e2e, Canvas2D

The WebGPU e2e run uses Chromium's software adapter (SwiftShader) with `?gpureadback`, which renders to an
offscreen texture and copies frames to a 2D canvas, because headless software adapters can't present to a
webgpu canvas. Real browsers use the normal swap chain.

## Layout

- `sim/` Rust core: `world.rs` (state, tick, autonomy, economy, social), `path.rs` (A*), `defs.rs` (JSON content), `api.rs` (C ABI).
- `web/` shell: `app.js` loop/input/persistence, `render-gpu.js` (WebGPU + WGSL), `render.js` (Canvas2D fallback; its object shapes are shared by both renderers), `ui.js`, `audio.js`, `store.js`, `sw.js`, `defs.json` (all objects, jobs, traits, buffs).
- Modding: edit `web/defs.json` or load your own via Menu > Load mod. Interactions are declarative (need deltas, skill, anim, sound).

See SPEC.md for the original spec and the notes below for what differs.

## Notes
- 1 game minute = 5 ticks; a day is 12 real minutes at 1x. Speeds: 1x, 3x, Ultra (20x).
- Snapshot output is a flat i32 array each frame, plus an events queue. Static layout (walls, floors, objects) is re-sent only when `layout_ver` changes.
- Saves record the defs fingerprint they were made under; loading under different content (e.g. a mod) is refused instead of silently dropping objects, and corrupt saves are validated before they can abort the WASM module. `sim.stateHash()` gives a canonical world-state hash, stable across save/load and replay. The replay command log caps at 50,000 entries and signals (`cmdLogTruncated` in the snapshot) instead of truncating silently.
- Out of v1 scope and not built: aging, multi-floor, 3D, multiplayer, pets, weather.
