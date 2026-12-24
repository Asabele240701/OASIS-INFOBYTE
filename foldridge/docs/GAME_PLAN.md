# Foldridge — Game Design & Production Plan

|                 |                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| **Document**    | Game design document (GDD) + production plan                                                                  |
| **Version**     | 1.2 — 2026-12-24                                                                                              |
| **Status**      | In progress: open-island play added (§4.2); build order in §4.1.                                              |
| **Build today** | Four islands, on foot / jeep / boat / plane, jobs, patrol, map, PC and phone controls, three graphics presets |

---

## 1. Vision

**Foldridge is a low-poly open-island game: walk, drive, sail and fly between islands, take jobs, and get away
with the risky ones.** Flying stays the most joyful way to travel.
Calm when you want to explore, razor-sharp when you race the clock. It should feel like a polished indie PC
game that also runs well on a phone.

### 1.1 Design pillars

Every feature is checked against these. If it doesn't serve at least one, it is cut.

| Pillar              | Meaning                                                                                                             | Test                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| **Flow**            | Flying feels great second-to-second: responsive, readable speed, satisfying near-misses.                            | Would someone fly around for 5 minutes with no goal?  |
| **Mastery**         | Courses reward skill and repetition. Shaving 0.3 s off a run matters.                                               | Do players hit "restart" voluntarily?                 |
| **Place**           | The island has personality and landmarks you remember.                                                              | Can a player give directions ("past the lighthouse")? |
| **Runs everywhere** | 60 fps on an 8 GB i5 PC with integrated graphics, and on a 3-year-old phone. Never ship a feature that breaks this. | Governor stays at level ≤ 2 on reference devices.     |

### 1.2 Target experience

- **10 seconds:** the first takeoff feels good. Speed, wind, the plane banks, the island opens up.
- **10 minutes:** the player finishes their first course, earns a bronze medal, and immediately retries for silver.
- **10 hours:** gold medals, all collectibles found, every plane unlocked, ghost-racing their own best lines.

### 1.3 Reference feel (genre, not imitation)

Arcade flight time-trials and wingsuit-style proximity flying: low-level speed, ring gates, instant restarts,
ghost replays. Visual identity stays our own: faceted low-poly, height-tinted terrain, warm palette.

---

## 2. Game loops

```
CORE LOOP (seconds–minutes)
  Pick course ─► Rolling start ─► Thread rings ─► Finish ─► Results (time, medal, splits)
        ▲                                                         │
        └──────────── Retry (R, < 0.5 s) ◄────────────────────────┘

META LOOP (hours)
  Medals ─► Unlock courses / planes / paint ─► Harder courses ─► Better medals
  Free flight ─► Find collectibles & landing spots ─► Achievements
```

**Modes**

| Mode                     | Milestone    | Purpose                                                              |
| ------------------------ | ------------ | -------------------------------------------------------------------- |
| Free Flight              | exists       | Relaxed exploration; hosts collectibles and landing challenges (M2). |
| Time Trial               | M1           | The core skill mode: ring courses, medals, splits, ghosts (M2).      |
| Photo Mode               | M2           | Pause, free camera, filters; shareable screenshots.                  |
| Ghost Race / Multiplayer | M5 (stretch) | Race other players' ghosts, then live races.                         |

---

## 3. Where we are (technical baseline)

What exists and matters for planning:

- `src/game/sim.ts` — fixed-step 60 Hz flight sim, no randomness (good: deterministic, enables ghosts/replays).
  Top speed 46 m/s, thrust 40 m/s², turn rate 2.1 rad/s. Ground contact only bumps (`impact` value); no crashes.
- `src/game/createWorld.ts` — scene, terrain (150×150 faceted grid), sky dome shader, moving water, shadows,
  ~900 instanced props, clouds. Trees/rocks have known positions (usable for collision).
- `src/game/perf.ts` — 60 fps frame limiter + quality governor (tested).
- `src/game/FlightScene.tsx` — **~940-line monolith**: input, game loop, camera, HUD and menus in one component.
  This must be split before features pile on (Milestone 0).
- World scale: **one island**, measured at ≈ 300 × 285 m of land (≈ 62,500 m²), peak ≈ 27 m, inside a 460 m terrain square.
  **At 46 m/s it is crossed in ~7 s.**
  M1 courses weave around this island; M3 grows the world.
- Settings stored in `localStorage["foldridge-v1"]`: wireframe, night, controls, quality.
- Known issues to fix in M0: Ctrl is a "sink" key (Ctrl+W closes the tab); resume after Esc sometimes stays paused.

---

## 4. Milestones overview

| Milestone | Name                            | Goal                                                                                                               | Est. effort\* |
| --------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------- |
| **M0**    | Foundation                      | Split the monolith, add game state machine, input layer, save v2, audio mixer, debug overlay. No visible features. | 3–4 days      |
| **M1**    | Vertical slice — "First Course" | One complete ring course with medals, engine audio, speed feel, crashes, settings menu. Proves the game.           | 8–10 days     |
| **M2**    | Content alpha                   | 6 courses, collectibles, landing challenges, ghosts, unlocks, Pro flight model, camera modes, music.               | 15–20 days    |
| **M3**    | Visual beta                     | Post-processing, time-of-day cycle, weather, particles, landmarks, larger archipelago with streaming terrain.      | 12–15 days    |
| **M4**    | PC release polish               | Main menu, loading, achievements, key rebinding, controller prompts, desktop build (Tauri).                        | 8–10 days     |
| **M5**    | Multiplayer (stretch)           | Shared ghosts, then live P2P races. Needs a signaling backend.                                                     | TBD           |

\* Rough focused-work days for one developer working with Claude. Re-estimate at each milestone review.

**Gate rule:** a milestone ships only when its exit criteria pass on the reference devices (§9). Unfinished
features move to the next milestone; they are not shipped half-done.

---

### 4.1 Build order (v1.1)

Realism comes from physics, weather and consequences, not heavier graphics: physics is nearly free on the
reference PC, film-style effects are not. This order **replaces the milestone order above**; the feature specs
in §5–§8 still apply. The flight model and bigger world move forward because courses and missions depend on both.

| Step  | Work                                                        | Notes                                                                           |
| ----- | ----------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **1** | Medium preset, automatic preset choice, built-in speed test | Results from the reference PC set the final Medium values.                      |
| **2** | Foundation (§5), real flight model, difficulty levels       | Lift needs airspeed, stall, energy from diving, banked turns.                   |
| **3** | Runway, landings, crashes and damage, engine sound          | Touchdown judged on sink rate and angle; solid trees and rocks.                 |
| **4** | Bigger world: about 3 km of islands                         | Chunks with distant detail levels, inside the memory budget (§9).               |
| **5** | Wind, ring courses with medals and ghosts, missions         | Crosswind, gusts, thermals, ridge turbulence. Cargo, rescue, precision landing. |
| **6** | Fuel, engine heat, emergencies, cockpit view                | Engine-out glides; working gauges.                                              |

**Difficulty levels**

| Level      | Flight model      | Wind  | Damage       | Fuel | Aids                         |
| ---------- | ----------------- | ----- | ------------ | ---- | ---------------------------- |
| **Casual** | Today's steering  | Off   | Off          | Off  | All                          |
| **Pilot**  | Real, with stalls | Light | Crashes only | Off  | Stall warning, landing guide |
| **Ace**    | Real, with stalls | Full  | Full         | On   | None                         |

**Cut for the reference PC:** ambient occlusion, volumetric clouds, real-time reflections, large photo textures.
Where §8 lists any of these they are optional High/Ultra extras, never required.

### 4.2 Open-island play (v1.2)

The style is modern open-world action: go anywhere, use any vehicle, choose your own jobs. The islands, people,
names and jobs are Foldridge's own.

**Built:** four islands with five villages; walking, jeeps, boats, floatplane; three job types; patrol with alert
levels, escape and fines; map; saved cash and progress; a garage in every village selling four vehicles. This covers part of steps 4 and 5 above.

**Next, in order**

1. More to spend cash on: paint, and a house to start from. (Vehicles are done.)
2. People in the villages and light traffic, inside the memory and frame budgets (§9).
3. A short story: a few named characters and 8–10 written missions.
4. Engine, footstep and patrol sounds.
5. A harbour on each island. (Coast roads are done.)

---

### 4.3 Visual overhaul (v1.3)

**Built:** textured ground and asphalt coast roads on every island; modelled vehicles, houses and trees; grass; sea with
depth colour, reflections and foam; sun, clouds and haze; glow, grading and speed blur; six playable characters; a day
and night cycle of 30 minutes each. Contact shadows and sun shafts run on High only, so the cuts in §4.1 still hold for
the reference PC.

**Not yet measured:** frame rate on the reference PC. Run "Test graphics speed" there and tune Medium from the result.

---

## 5. Milestone 0 — Foundation

Nothing the player sees changes, but every later feature depends on this.

### 5.1 Target code layout

```
src/game/
  core/       loop.ts (fixed step + interpolation), state.ts (game state machine), events.ts (typed event bus)
  sim/        sim.ts, flightCasual.ts, flightPro.ts (M2), collision.ts
  modes/      freeFlight.ts, timeTrial.ts
  content/    courses/*.json, landmarks.ts, collectibles.ts
  render/     world.ts, terrain.ts, sky.ts, water.ts, vegetation.ts, craft.ts, rings.ts, camera.ts, fx/, post.ts
  audio/      mixer.ts, engine.ts, sfx.ts, ambience.ts, music.ts
  input/      actions.ts, keyboard.ts, mouse.ts, touch.ts, gamepad.ts, bindings.ts
  save/       settings.ts, progress.ts, ghosts.ts, migrate.ts
  perf.ts
src/ui/       Hud.tsx, PauseMenu.tsx, Settings/*.tsx, Results.tsx, CourseSelect.tsx, Toasts.tsx
```

### 5.2 Architecture rules

1. **Sim is deterministic and fixed-step** (60 Hz). No `Math.random`, no wall-clock time inside the sim.
   This makes ghosts, replays and fair leaderboards possible.
2. **Render reads interpolated state** (already in place) and never writes to the sim.
3. **Input is action-based:** devices write to an `InputState` (`thrust`, `steer`, `pitchLook`, `yawLook`,
   `climb`, `descend`, `restart`, `pause`…). Gameplay never reads raw key codes. Enables rebinding (M4).
4. **React owns menus only.** Per-frame HUD values are written through refs (as today), only on change.
5. **No allocations in the frame loop.** Reuse vectors and arrays; avoids GC hitches that break 60 fps.
6. **Game state machine:** `Boot → Title → (FreeFlight | TimeTrial(courseId)) → Results`, plus `Paused`
   as an overlay state. Transitions emit events that audio, UI and analytics-free stats listen to.

### 5.3 Save system v2

- `localStorage["foldridge-v2"]`, validated with `zod` (already a dependency); automatic migration from v1.
- Split into `settings`, `progress` (medals, best times, splits, unlocks, collectibles, achievements) and
  `ghosts` (in IndexedDB; too large for localStorage).
- Corrupt or unknown data falls back to defaults without crashing; never throws on private browsing.

### 5.4 M0 tasks

- [ ] Extract camera, HUD, menus and input from `FlightScene.tsx` into the layout above.
- [ ] Add state machine + event bus; Free Flight runs as a mode.
- [ ] Input action layer (keyboard, mouse, touch, gamepad). Remove Ctrl as a sink key.
- [ ] Save v2 with zod schemas and v1 migration (unit tested).
- [ ] Audio mixer skeleton: one `AudioContext`, master → music / sfx / ambience buses, compressor on master,
      unlock on first gesture, suspend when hidden.
- [ ] Debug overlay (`?dev=1` or backtick): fps, governor level, draw calls, triangles, sim state, state machine.
- [ ] Fix resume-after-Esc pointer-lock bug.
- [ ] Link this plan from the README.

**Exit criteria:** game behaves exactly as today; `npm run typecheck`, lint and all tests pass; FlightScene
is under 200 lines.

---

## 6. Milestone 1 — Vertical slice ("First Course")

One course, finished to release quality. Everything else in the game will be built to this bar.

### 6.1 Feature: Ring courses & time trials

**Design intent:** the reason to master flying. Short, readable, endlessly retryable.

**Rules**

- Rings must be passed **in order**. The next ring is bright; the one after is dim; others are hidden or faint.
- **Rolling start:** you spawn 150 m before the start gate at cruising speed. The timer starts when you
  cross the start gate, so the first second is never wasted.
- A missed ring is not penalised by time: you must turn back and take it. An edge-of-screen arrow points to it.
- Finish gate stops the timer. Results screen appears after a 1 s slow-motion fly-through.
- **Instant restart:** R (keyboard), Y/△ (gamepad) or the Restart button → back at the rolling start in < 0.5 s.
  No loading, no confirmation. This is the single most important feel requirement of the mode.

**Numbers (initial tuning; adjust in playtests)**

| Parameter                             | Value                                                | Why                                         |
| ------------------------------------- | ---------------------------------------------------- | ------------------------------------------- |
| Ring outer radius                     | 6 m                                                  | Readable from ~200 m                        |
| Pass radius                           | 5 m (Easy 6 m, Hard 4 m)                             | Forgiving but not trivial                   |
| Ring spacing                          | 120–260 m                                            | 3–6 s between rings at speed                |
| Min turn radius allowed between rings | 55 m at full speed                                   | ≈ v²/thrust: 46²/40                         |
| Min ring clearance above terrain      | 6 m at center                                        | Never an unfair ground hit                  |
| Course length                         | 60–120 s gold time                                   | Short enough to retry endlessly             |
| Medals                                | Gold = dev best × 1.08, Silver × 1.18, Bronze × 1.35 | Bronze for most, gold for dedicated players |
| Hidden 4th medal "Ridge"              | dev best × 0.99                                      | For the top 1%                              |

**Pass detection (tech):** each sim step, test the segment from previous to current position against the ring's
plane; if it crosses and the hit point is within the pass radius, the ring is taken. Sub-step accurate, so fast
flight never tunnels through a ring.

**Course data** (`src/game/content/courses/*.json`, validated by zod):

```json
{
  "id": "coastline-loop",
  "name": "Coastline Loop",
  "difficulty": "easy",
  "start": { "x": 0, "y": 18, "z": 210, "yaw": 3.14 },
  "rings": [{ "x": 40, "y": 14, "z": 120, "yaw": 2.9, "pitch": 0, "radius": 6 }],
  "medals": { "ridge": 61.2, "gold": 66.8, "silver": 73.0, "bronze": 83.5 }
}
```

**Authoring tools**

- **In-game course editor** (`?dev=1`, key E): fly to a spot, press Space to drop a ring aligned to your
  heading, Backspace to remove the last one, C to copy the course JSON.
- **Course validator** (`npm run validate:courses`): checks spacing, terrain clearance along each leg
  (sampled every 2 m with `heightAt`), turn radius between legs, and that medal times are ordered.
  Runs in CI/tests so a broken course can't ship.

**HUD (time trial)**

- Top center: running time `00:42.37`, ring counter `7 / 12`.
- Split boxes at 25 / 50 / 75 %: delta vs personal best, green (faster) / red (slower), shown 2 s.
- Off-screen arrow to the next ring at the screen edge, with distance in metres.
- Phone: timer stays top-center; arrow and splits avoid the stick and Rise/Sink buttons.

**Feedback**

- Ring passed: ring flashes white, scales up and fades (0.25 s); chime whose pitch steps up each ring in a
  clean streak; short burst of paper-like particles.
- Ring missed: ring turns red briefly; arrow pulses.
- Finish: slow-motion 0.3× for 1 s, medal stinger, results card.

**Results screen:** final time, medal earned (with next medal's target), delta vs best, splits table,
buttons: Retry (default focus), Next course, Course select. New best → "Personal best" banner.

**M1 content:** one course, **Coastline Loop** (easy, 12 rings, ≈ 70 s): tour of the beaches, one dip
into a valley, finish over the spawn hill. Doubles as the tutorial.

**Acceptance criteria**

- [ ] Course loads in < 200 ms; restart in < 0.5 s.
- [ ] Ring detection never misses a valid pass at max speed (unit test with scripted paths).
- [ ] Medal and best time persist across reloads.
- [ ] Playable start-to-finish with keyboard+mouse, touch, and gamepad.
- [ ] Playtest: 4 of 5 new players earn bronze within 3 attempts.

### 6.2 Feature: Engine & ambient audio

**Design intent:** sound sells speed more than visuals do. Everything is synthesized with WebAudio in M1
(zero download, instant), with recorded samples as a fallback if synthesis sounds cheap in playtests.

| Sound                         | Model                                                                                                                    | Driven by                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Engine                        | 2 detuned sawtooth oscillators + filtered noise through a low-pass; amplitude modulated at prop frequency for the "buzz" | Throttle (pitch +60 %, cutoff, gain), airspeed (+15 % pitch), spool-up/down time 0.35 s / 0.8 s |
| Wind                          | Existing looped noise                                                                                                    | Gain and cutoff rise with airspeed²                                                             |
| Proximity whoosh              | Band-pass noise swell, stereo-panned to the side the terrain is on                                                       | Height above ground < 6 m and speed > 25 m/s                                                    |
| Ring chime / split / medal    | Short synth tones, pitch rises with streak                                                                               | Time-trial events                                                                               |
| Hard landing / crash / splash | Filtered noise bursts + low thump                                                                                        | Impact speed                                                                                    |
| UI                            | Soft click and hover ticks                                                                                               | Menu focus and press                                                                            |
| Ocean                         | Noise with slow swell LFO                                                                                                | Distance to coastline                                                                           |

**Mixing:** master compressor; music ducks −6 dB under stingers; separate volume for master, music, effects,
ambience (Settings). Muted when the tab is hidden. No sound before the first user gesture (browser rule).

**Acceptance:** engine responds to throttle within 100 ms; no clipping at max intensity (meter in debug
overlay); volume sliders apply live; works on iOS Safari after first tap.

### 6.3 Feature: Speed & game feel

| Effect         | Spec                                                                                                                            | Setting                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Speed FOV      | Base FOV → +12° at top speed, eased (time constant 0.4 s)                                                                       | Base FOV 60–100°, "Speed FOV" on/off |
| Camera shake   | Trauma model: trauma from high speed (> 38 m/s), proximity, hard landings, crashes; shake = trauma², smooth noise, decays 1.5/s | Shake 0–100 %                        |
| Speed lines    | Camera-space streaks, fade in from 35 m/s                                                                                       | Speed effects on/off                 |
| Wingtip trails | Ribbon trails from both wingtips during hard turns and at high speed                                                            | Graphics ≥ Medium                    |
| Banking        | Plane banks visibly more in hard turns; camera rolls 30 % of plane roll                                                         | —                                    |
| Near-miss      | Pass within 3 m of terrain or a tree at > 30 m/s → whoosh + brief HUD flash (feedback only; no score in M1)                     | —                                    |

All motion effects are off when the OS asks for reduced motion.

### 6.4 Feature: Crashes

Today the ground only bumps the plane. Crashes give skill and risk meaning.

| Impact (speed into surface)              | Result                                             |
| ---------------------------------------- | -------------------------------------------------- |
| < 8 m/s                                  | Clean landing / touch-and-go                       |
| 8–18 m/s                                 | Hard landing: shake, scrape sound, lose 40 % speed |
| > 18 m/s, or nose-down > 35° at > 25 m/s | **Crash**                                          |
| Tree trunk / rock hit at > 12 m/s        | **Crash** (new tree/rock collision)                |

- **Tree and rock collision:** prop positions are known; store them in a 16 m spatial-hash grid and test a
  cylinder (trunk) or sphere (rock) only against the plane's grid cell. Cost: a few checks per step.
- **Crash sequence:** 0.3 s slow motion → the plane splits into its existing parts (wing, tail, fin, nose…)
  as tumbling debris → dust or water-spray burst → camera holds and slowly orbits → after 1.5 s
  "Crashed — R to restart".
- **Respawn:** Free Flight respawns at the last safe point (recorded every 2 s when well above ground).
  Time Trial restarts the course (Easy difficulty: optional checkpoint respawn with +5 s).
- **Crash mode setting:** _Realistic_ (above), _Forgiving_ (thresholds ×1.6), _Off_ (today's behaviour).

**Acceptance:** no crash from normal landings on flat ground; crashes feel fair in a 5-player test
(no "that wasn't my fault" reports traced to collision bugs).

### 6.5 Feature: Settings menu

Reachable from the title screen, the pause menu, and Esc. Changes apply live; "Reset to defaults" per tab.
Navigable with mouse, touch, keyboard (arrows/Enter/Esc) and gamepad (D-pad/A/B), with visible focus.

| Tab               | Options                                                                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Graphics**      | Preset: Low / Medium / High / Ultra; Auto-performance on/off; Shadows: Off / Low / High; Resolution scale 50–100 %; Wireframe; Show FPS |
| **Display**       | Field of view 60–100°; Fullscreen; Frame cap 30 / 60 / Display rate                                                                     |
| **Controls**      | Scheme: PC / Smartphone; Mouse sensitivity 0.25–3×; Invert Y; Gamepad deadzone and sensitivity; (M4: key rebinding)                     |
| **Audio**         | Master, Music, Effects, Ambience volume; Mute when unfocused                                                                            |
| **Gameplay**      | Crash mode; Camera shake %; Speed effects; HUD size; Units (m/s, km/h, knots)                                                           |
| **Accessibility** | Reduced motion (follows OS by default); High-contrast rings; Colour-blind-safe ring palette; Hold-to-toggle for Rise/Sink               |

**Acceptance:** every option persists and takes effect without a reload; the menu is fully usable at
390 × 844 (phone) and with a gamepad alone.

### 6.6 M1 task order

1. Ring entity + pass detection + unit tests
2. Time-trial mode: rolling start, timer, finish, instant restart
3. Course JSON schema, editor, validator; author **Coastline Loop**
4. Time-trial HUD, off-screen arrow, splits, results screen, medals + persistence
5. Engine, wind, proximity, ring and crash audio
6. Speed FOV, shake, speed lines, wingtip trails
7. Crash model, tree/rock collision, debris, respawn rules
8. Settings menu (all tabs above) wired to save v2
9. Playtest round 1 (5 players) → tuning pass → milestone review

**M1 exit criteria:** a new player can open the game, pick Time Trial, finish Coastline Loop, see a medal,
retry, change settings, and it all holds 60 fps on reference devices.

---

## 7. Milestone 2 — Content alpha

| Feature                | Summary                                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **6 courses**          | Coastline Loop (easy), Pine Slalom (medium, low-level through forest), Valley Thread (medium), Ridge Runner (hard, along the spine), Cloud Steps (medium, vertical), Night Lanterns (hard, night only). |
| **Ghosts**             | Record position + rotation at 20 Hz, quantized (~25 KB per 2-min run) to IndexedDB. Race your best; translucent plane + trail. Later: import/export ghost codes.                                        |
| **Collectibles**       | 30 paper **Fold Cranes** hidden in free flight (caves, under arches, peak tops). Counter in menu; chime + map marker once found.                                                                        |
| **Landing challenges** | 8 marked spots (hilltop, beach, pier, ridge saddle). Land below 6 m/s inside the circle → star rating by precision and speed.                                                                           |
| **Planes & unlocks**   | _Kestrel_ (default, balanced), _Heron_ (slow, floaty, tight turns; unlock: 3 bronze), _Swift_ (fast, heavy, wide turns; unlock: 3 gold). Paint jobs from collectibles.                                  |
| **Pro flight model**   | Optional: stick controls pitch and roll, lift depends on airspeed, stall below 14 m/s, diving trades height for speed. Casual stays the default.                                                        |
| **Camera modes**       | Chase (default), Close chase, Cockpit, Cinematic (fixed points along course). C cycles.                                                                                                                 |
| **Photo mode**         | Pause, free camera within 60 m, FOV, depth of field, colour filters, hide HUD, save PNG.                                                                                                                |
| **Music**              | Calm exploration layer + a rhythmic time-trial layer that fades in on the start gate. CC0/licensed, ≤ 3 MB, lazy-loaded.                                                                                |

**Exit criteria:** all courses validated and medal-tuned from playtests; ghosts replay exactly
(determinism test: replay a recorded run through the sim, end position within 1 cm).

---

## 8. Milestones 3–5

### M3 — Visual beta

- **Post-processing** (three.js EffectComposer, each tied to governor levels): anti-aliasing (SMAA), soft bloom
  on sun/water highlights, ambient occlusion (Ultra only), colour grading via 3D LUT, vignette.
- **Time of day:** continuous sun path, sky gradients keyed at dawn / noon / golden hour / dusk / night; lights,
  fog and water colour follow. Day/Night button becomes a time slider. Optional real-time cycle (24 min/day).
- **Weather:** clear, haze, light rain (GPU particles + darker grade), low fog banks in valleys, gusts that push the plane.
- **Effects:** water spray on low passes, dust on landing, cloud wisps when flying through clouds, birds flocks.
- **Landmarks:** lighthouse (east cape), grass airstrip (spawn), fishing village + pier, stone arch on the ridge,
  shipwreck on the reef. Each anchors a course and a landing challenge.
- **World growth:** archipelago of 3 islands (~3 km across). Terrain in 128 m chunks with 3 LOD rings,
  vegetation per chunk, streamed around the player. Removes the "7-second island" limit.

### M4 — PC release polish

- Title screen with animated fly-by; main menu; loading screen with tips; credits.
- Key rebinding UI (built on the M0 action layer); controller button prompts (Xbox / PlayStation glyphs auto-detected).
- 20 achievements (local): "Gold on every course", "All cranes", "Land on the lighthouse", "No-crash gold"…
- Desktop build with **Tauri** (small installer, native window, fullscreen); itch.io first, Steam later
  (Steamworks achievements map 1:1 to ours).
- Final perf pass on the device matrix; store screenshots and trailer captured with photo mode.

### M5 — Multiplayer (stretch)

1. **Async:** share ghost codes; daily course with a local leaderboard of imported ghosts.
2. **Live:** up to 8 players race via WebRTC using the existing `src/lib/multiplayer/p2p.ts` (`P2PRoom`).
   Requires a signaling backend (database + auth in this template). Positions at 20 Hz with interpolation;
   race results host-validated.

---

## 9. Performance budget

**Reference devices**

| Tier                    | Example class                                                          | Target                                   |
| ----------------------- | ---------------------------------------------------------------------- | ---------------------------------------- |
| **PC Medium (primary)** | 8 GB RAM, Intel i5, integrated graphics, 1920 × 1080, Ubuntu 24.04 LTS | 60 fps at Medium, never below 45         |
| PC High                 | Laptop with stronger integrated GPU (Intel Iris Xe / Apple M1)         | 60 fps at High, governor step ≤ 1        |
| PC Ultra                | Desktop with a mid-range discrete GPU                                  | 60 fps at Ultra (post-processing on)     |
| Phone                   | ~3-year-old mid-range Android / iPhone 12                              | 60 fps at Low/Medium, governor level ≤ 2 |

**Per-frame budget (16.6 ms)**

| Item                                                  | Budget                        |
| ----------------------------------------------------- | ----------------------------- |
| Sim + collision + gameplay                            | ≤ 1.0 ms                      |
| Render CPU (culling, matrix updates, draw submission) | ≤ 4.0 ms                      |
| GPU                                                   | ≤ 11 ms                       |
| Draw calls                                            | ≤ 150 (instancing everywhere) |
| Triangles                                             | ≤ 400k High, ≤ 150k Low       |
| Per-frame allocations                                 | 0 in steady flight            |

**Memory (hard ceiling 1 GB)** — browser tab plus graphics data, because integrated graphics share system RAM.

| State                             | Budget     |
| --------------------------------- | ---------- |
| Normal play                       | 500–700 MB |
| Peaks (streaming islands, storms) | ≤ 850 MB   |
| Hard ceiling                      | 1 GB       |

- Unload distant terrain chunks and reuse their buffers.
- Estimate memory in the debug overlay (geometry + textures + shadow maps + audio), since browsers give no exact figure.
- Above 850 MB estimated, shorten the terrain distance automatically.
- Release check: a 30-minute flight, read in the browser's task manager, must not keep growing.

**Load:** first playable < 3 s on broadband; JS ≤ 1.2 MB gzipped; audio/music lazy-loaded after the first frame.

**Presets** live in `src/game/quality.ts`:

|                                        | High           | Medium                         | Low     |
| -------------------------------------- | -------------- | ------------------------------ | ------- |
| Resolution cap (× CSS pixels, desktop) | 2              | 1 (native on a full HD screen) | 1       |
| Shadows                                | 2048 map, 70 m | 1024 map, 45 m                 | Off     |
| Shadows cast by                        | Everything     | Plane, trees, rocks            | —       |
| Water grid                             | 160 × 160      | 80 × 80                        | 80 × 80 |

The starting preset comes from the graphics chip name: dedicated GPUs and Apple chips get High, integrated and
unknown ones Medium, phones and browsers without graphics acceleration Low.

Every new visual feature must be placed in a preset and register with the governor (`stepsFor`, `PERF_LEVELS`) so it can be scaled back
automatically. Numbers above must be measured on real devices at each milestone review; they cannot be
verified in a headless test environment.

---

## 10. UX flow

```
Title ─► Main menu ─┬─► Free Flight ───────────────────────────► (Pause)
                    ├─► Time Trials ─► Course select ─► Run ─► Results ─┬─► Retry
                    │                                                  ├─► Next course
                    │                                                  └─► Course select
                    ├─► Settings
                    └─► Credits
Pause menu: Resume · Restart · Settings · Quit to menu
```

- Every screen works with mouse, touch, keyboard and gamepad; Esc / B always goes back.
- Phone: all hit targets ≥ 44 px; HUD respects safe areas (already in place).
- Loading or transitions never exceed 1 s without feedback.

---

## 11. Quality assurance

**Automated (every change)**

- Unit tests: ring pass detection, course validator, save migration, crash thresholds, collision grid,
  governor (exists), ghost determinism.
- Playwright smoke test: load, start Coastline Loop, fly a scripted path through all rings via the
  `__controlsTest` hook, assert results screen and saved best time; no console errors.
- Typecheck, lint, format check.

**Manual test matrix (milestone reviews)**

| Platform                       | Browsers / inputs                                                         |
| ------------------------------ | ------------------------------------------------------------------------- |
| **Ubuntu 24.04 LTS (primary)** | Firefox and Chrome, 1920 × 1080; mouse+keyboard; Wayland and X11 sessions |
| Windows                        | Chrome, Edge, Firefox; mouse+keyboard; Xbox controller                    |
| macOS                          | Safari, Chrome; trackpad; PlayStation controller                          |
| iOS                            | Safari (iPhone + iPad)                                                    |
| Android                        | Chrome                                                                    |
| Displays                       | 60 Hz, 120 Hz, 144 Hz; 1080p and 4K                                       |

**Playtests:** 5 new players per milestone. Observe the first 10 minutes without helping. Track: time to
first ring, restarts per course, medal distribution, where people get lost, any "unfair" crash.
Targets: easy course bronze in ≤ 3 tries for 80 % of players; gold needs real practice (~10+ tries).

No online telemetry: stats stay on the player's device.

---

## 12. Risk register

| Risk                                              | Likelihood | Impact | Mitigation                                                                      |
| ------------------------------------------------- | ---------- | ------ | ------------------------------------------------------------------------------- |
| Post-processing too heavy on phones               | High       | High   | Every pass tied to governor levels; phone default excludes them.                |
| Island too small for varied courses               | High       | Medium | M1/M2 courses weave and use altitude; M3 archipelago with chunked terrain.      |
| Synth audio sounds cheap                          | Medium     | Medium | Keep the synth engine interface; swap in CC0 samples behind it.                 |
| Crashes feel unfair                               | Medium     | High   | Generous thresholds, validator clearance rules, Forgiving/Off modes, playtests. |
| Refactor (M0) breaks existing behaviour           | Medium     | Medium | Do it before features; Playwright smoke test before/after.                      |
| iOS audio / pointer-lock quirks                   | Medium     | Medium | Gesture-unlocked audio; touch scheme never uses pointer lock.                   |
| Browser on Ubuntu draws without the graphics chip | Medium     | High   | Game detects it and tells the player how to turn acceleration on.               |
| Scope creep                                       | High       | High   | Pillars + milestone gates; cut, don't half-ship.                                |
| Multiplayer needs servers                         | Certain    | Medium | Deferred to M5; async ghost codes first need no server.                         |
| Desktop build toolchain (Rust for Tauri)          | Low        | Low    | Only needed in M4; web build stays primary.                                     |

---

## 13. Definition of done (every feature)

- Works with PC and Smartphone schemes (and gamepad where relevant).
- Holds 60 fps on reference devices, or scales via the governor.
- Respects settings: reduced motion, volume, crash mode, quality.
- Persists what it should; survives reload and private browsing.
- Tests added or updated; typecheck, lint, tests pass; no console errors.
- README / this plan updated if behaviour or controls changed.

---

## 14. Immediate next steps

1. Run **Test graphics speed** on the reference PC and record the results here; adjust Medium if it misses 60 fps.
2. Start step 2 of the build order (§4.1): foundation tasks (§5.4), then the real flight model.
