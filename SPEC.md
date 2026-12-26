# Hearthsim

A browser-native life sim. One household, 4 Sims, one lot. WASM core, no install, save in IndexedDB.

## Decisions
- Sim core language: **Rust** (compiled to WASM).
- Renderer: **WebGPU** (3D low-poly, orthographic isometric camera, shadows), Canvas2D fallback.
- Save format: versioned JSON.

## Core loop
Needs decay -> player queues actions -> Sim pathfinds, acts, mood shifts -> relationships/skills/money change -> day rolls over. Free play, no win state. Goals optional.

## Simulation (Rust -> WASM, deterministic tick)
- Fixed timestep 10 Hz sim, render decoupled. Seeded RNG, replayable.
- Needs: hunger, energy, bladder, hygiene, fun, social, comfort, room. 0-100, decay rates by trait.
- Mood = weighted needs + buffs/debuffs with timers.
- Autonomy: utility AI scoring advertised interactions; player queue overrides. Idle Sims choose highest utility, never stand frozen.
- Time: pause / 1x / 3x / ultra. Day/night cycle, work/school schedule off-lot.
- Economy: simoleons, job levels, bills, buy/sell catalog.
- Relationships: friendship/romance axes, conversation topics, memory of events.
- Skills: cooking, logic, charisma, mechanical, creativity. Level 0-10, unlock interactions.
- Aging optional toggle: baby -> elder, death, ghost. Default off for v1.

## World
- Grid lot 32x32, walls/floors/doors/windows, multi-floor v2.
- Objects advertise interactions with preconditions/effects: fridge, stove, bed, toilet, shower, TV, sofa, easel, chess, phone.
- Build/buy mode: place, rotate, delete, wall tool, floor paint. Catalog with price, comfort, fun ratings.
- Pathfinding A* on grid, door portals, object approach tiles, queue cancellation, stuck recovery (teleport after 5s fail, log it).

## Rendering (WebGL2 or Canvas2D, JS/TS shell)
- Isometric 2.5D sprites first; 3D low-poly v2. Camera pan/zoom/rotate 90 degrees.
- Sim sprites with 8-direction walk, action animations, thought/speech bubbles, plumbob colored by mood.
- UI: portraits + need bars, action queue icons, build catalog, clock, funds. Keyboard shortcuts, touch support.
- Sound: WebAudio blips per interaction, ambient toggle. No autoplay.

## Architecture
- `sim.wasm`: pure state machine, no DOM. Input = command queue. Output = snapshot diff.
- JS shell: render, input, persistence, audio.
- Save format versioned JSON/binary, export/import file, autosave 60s.
- Modding: object definitions in JSON, interactions declarative (needs delta, skill, animation id).

## Performance budget
- WASM <= 2 MB gzipped, first load <= 14 KB shell + lazy assets, 60 fps mid laptop, sim tick <= 2 ms.
- Works offline after first load (service worker).

## v1 scope (ship)
1 lot, 4 Sims, 8 needs, 20 objects, build/buy, jobs off-lot, relationships basic, save/load.
**Out:** multiplayer, open world, pets, weather, 3D, aging.

## Milestones
1. Tick + needs + 1 Sim + fridge/bed/toilet loop playable
2. Pathfinding + queue + autonomy
3. Build/buy + catalog + economy
4. Relationships/skills/mood buffs
5. Polish: bubbles, sound, save export, PWA
