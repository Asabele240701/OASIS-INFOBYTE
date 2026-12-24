# Foldridge

A low-poly free-flight game: fly a small glider around a faceted island. Built with React, TanStack Start and three.js.

## Run it

Needs Node.js 22 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:8080. To play on a phone, keep it running and open `http://<your-computer-ip>:8080` on the same Wi-Fi.

## Controls

Pick **PC** or **Smartphone** on the start screen.

| Action                | PC                              | Smartphone                |
| --------------------- | ------------------------------- | ------------------------- |
| Look / aim            | Mouse                           | Drag the screen           |
| Thrust / brake        | W / S                           | Left stick up / down      |
| Turn                  | A / D                           | Left stick left / right   |
| Rise / sink           | Space / Shift                   | Rise / Sink buttons       |
| Pause                 | Esc                             | Pause button              |
| Respawn               | R, or Respawn in the pause menu | Respawn in the pause menu |
| Wireframe / day-night | F / L                           | Wire / Day buttons        |

A gamepad works too: left stick flies, right stick looks.

## Graphics and performance

- **High / Medium / Low** button: Medium is built for integrated graphics at full HD. The game picks a starting preset from your graphics chip; your own choice is remembered.
- **Test graphics speed** on the start screen flies the same lap on all three and recommends one (about 20 seconds).
- Rendering is capped at 60 fps. If a device can't hold 60, quality steps down automatically (shadow detail, then resolution, then shadows off) and back up when there is headroom. The number under the speed bar is the live frame rate.

## Code

- `src/game/FlightScene.tsx` — game loop, input, HUD
- `src/game/createWorld.ts` — scene, terrain, sky, water, shadows, vegetation
- `src/game/sim.ts` — flight physics
- `src/game/quality.ts` — graphics presets and automatic choice
- `src/game/benchmark.ts` — built-in speed test
- `src/game/perf.ts` — 60 fps limiter and automatic quality (tests in `perf.test.ts`)

## Roadmap

See [docs/GAME_PLAN.md](docs/GAME_PLAN.md) for the full design and production plan.
