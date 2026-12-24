# Foldridge

A low-poly open-island game: explore four islands on foot, by jeep, boat and floatplane, take paid jobs, and shake off the patrol. Built with React, TanStack Start and three.js.

## Run it

Needs Node.js 22 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:8080. To play on a phone, keep it running and open `http://<your-computer-ip>:8080` on the same Wi-Fi.

## Controls

Pick **PC** or **Smartphone** on the start screen.

| Action                                    | PC      | Smartphone                 |
| ----------------------------------------- | ------- | -------------------------- |
| Look / aim                                | Mouse   | Drag the screen            |
| Walk, drive, sail                         | W A S D | Left stick                 |
| Get in or out                             | E       | Button that appears        |
| Take a job (in the amber light)           | T       | Button that appears        |
| Open a garage                             | B       | Button that appears        |
| Run / sink in the plane                   | Shift   | Run / Sink button          |
| Jump / handbrake / rise                   | Space   | Jump / Brake / Rise button |
| Back to Saltmarsh (drops the current job) | R       | Pause menu                 |
| Pause                                     | Esc     | Pause button               |
| Wireframe / day-night                     | F / L   | Wire / Day buttons         |

A gamepad works too: left stick moves, right stick looks, top button gets in or out, left button takes a job.

## Jobs

Follow the amber dot on the map and the amber light in the world. Cash and progress are saved in the browser.

- **Parcel run**: reach the next village before the timer ends.
- **Unmarked cargo**: pays more, but the patrol chases you. Get 55 m away or take off to lose them; being caught costs a fine and the cargo.
- **Survey flight**: fly through four sky markers in two minutes.

## Vehicles

Every village has a garage (green dot on the map). Buy with job cash; anything you own can be brought to any village for free, and is kept between visits.

| Vehicle          | Price  | Top speed | Replaces or joins                |
| ---------------- | ------ | --------- | -------------------------------- |
| Dune buggy       | $600   | 29 m/s    | Joins the jeep (22 m/s)          |
| Speedboat        | $1,200 | 38 m/s    | Joins the fishing boat (25 m/s)  |
| Roadster         | $2,000 | 37 m/s    | Joins the jeep                   |
| Swift floatplane | $3,500 | 64 m/s    | Replaces the floatplane (46 m/s) |

Prices and engines are set in `src/game/catalog.ts`.

## Graphics and performance

- **High / Medium / Low** button: Medium is built for integrated graphics at full HD. The game picks a starting preset from your graphics chip; your own choice is remembered.
- **Test graphics speed** on the start screen flies the same lap on all three and recommends one (about 20 seconds).
- Rendering is capped at 60 fps. If a device can't hold 60, quality steps down automatically (shadow detail, then resolution, then shadows off) and back up when there is headroom. The number in the corner panel is the live frame rate.

## Code

- `src/game/FlightScene.tsx` — game loop, input, HUD
- `src/game/createWorld.ts` — scene, terrain, sky, water, shadows, vegetation
- `src/game/sim.ts` — flight physics
- `src/game/openWorld.ts` — walking, driving, boats, jobs and patrol rules (tests in `openWorld.test.ts`)
- `src/game/places.ts` — villages, houses and moorings
- `src/game/openScene.ts`, `src/game/OpenHud.tsx` — drawing and map for the above
- `src/game/quality.ts` — graphics presets and automatic choice
- `src/game/benchmark.ts` — built-in speed test
- `src/game/perf.ts` — 60 fps limiter and automatic quality (tests in `perf.test.ts`)

## Roadmap

See [docs/GAME_PLAN.md](docs/GAME_PLAN.md) for the full design and production plan.
