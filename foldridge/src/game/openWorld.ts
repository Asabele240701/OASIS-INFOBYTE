/**
 * Open-island play: walk, drive, fly, take jobs, and shake off the patrol.
 * Pure rules with a fixed step and no randomness, so it can be tested without a renderer.
 */
import { MODELS, isForSale, type ModelId } from "./catalog.ts";
import { garagesFor, type Garage, type Place, type Spot } from "./places.ts";
import { CLEARANCE, type Sim } from "./sim.ts";
// People and vehicles stand on the ground as drawn, so they never tilt to bumps you cannot see.
import { WATER, drawnHeightAt as heightAt } from "./terrain.ts";

export type Ride = "foot" | "jeep" | "boat" | "plane";

export type Body = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  vy: number;
  /** Position and heading one step ago, for smooth drawing. */
  px: number;
  py: number;
  pz: number;
  pyaw: number;
};

export type Vehicle = Body & { model: ModelId };

export type Obstacle = { x: number; z: number; r: number };

export type Input = {
  forward: number;
  /** Positive is left, as in the flight sim. */
  left: number;
  /** Jump on foot, handbrake in the jeep. */
  action: boolean;
  run: boolean;
  use: boolean;
  /** Accept the job on offer here. */
  accept: boolean;
};

export type Target = { x: number; y: number; z: number; r: number; air: boolean; label: string };
export type JobKind = "delivery" | "hot" | "survey";
export type Job = {
  kind: JobKind;
  title: string;
  pay: number;
  start: Target;
  targets: Target[];
  /** Seconds allowed once started; 0 means untimed. */
  limit: number;
};

export type OpenWorld = {
  ride: Ride;
  walker: Body;
  jeeps: Vehicle[];
  boats: Vehicle[];
  /** Bought models. Buying the Swift upgrades the one plane. */
  owned: ModelId[];
  garages: Garage[];
  /** Which jeep or boat is being driven. */
  driving: number;
  patrols: (Body & { stuck: number })[];
  camYaw: number;
  camPitch: number;
  heat: number;
  cooling: number;
  caught: number;
  cash: number;
  jobIndex: number;
  job: Job;
  /** -1 while the job waits to be picked up, then the index of the next target. */
  leg: number;
  timeLeft: number;
  message: string;
  messageFor: number;
  places: Place[];
  moorings: Spot[];
  obstacles: Map<string, Obstacle[]>;
};

const GARAGE_REACH = 8;
const BOARD_BOAT = 11;
const PATROL_MAX = 21;
const WALK = 4.5;
const RUN = 8;
const CELL = 8;
const REACH = 5;
const ESCAPE_DISTANCE = 55;
const ESCAPE_SECONDS = 8;
const CATCH_DISTANCE = 5;
const CATCH_SECONDS = 1.8;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function makeBody(x: number, z: number, yaw: number): Body {
  const y = heightAt(x, z);
  return { x, y, z, yaw, pitch: 0, roll: 0, speed: 0, vy: 0, px: x, py: y, pz: z, pyaw: yaw };
}

function remember(b: Body) {
  b.px = b.x;
  b.py = b.y;
  b.pz = b.z;
  b.pyaw = b.yaw;
}

export function indexObstacles(list: Obstacle[]) {
  const grid = new Map<string, Obstacle[]>();
  for (const o of list) {
    const key = `${Math.floor(o.x / CELL)},${Math.floor(o.z / CELL)}`;
    const cell = grid.get(key);
    if (cell) cell.push(o);
    else grid.set(key, [o]);
  }
  return grid;
}

/** Pushes a body out of trees, rocks and houses. Returns true when it touched one. */
function collide(grid: Map<string, Obstacle[]>, b: Body, r: number) {
  const cx = Math.floor(b.x / CELL);
  const cz = Math.floor(b.z / CELL);
  let hit = false;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const o of grid.get(`${cx + i},${cz + j}`) ?? []) {
        const dx = b.x - o.x;
        const dz = b.z - o.z;
        const d = Math.hypot(dx, dz) || 0.001;
        const gap = o.r + r;
        if (d >= gap) continue;
        b.x = o.x + (dx / d) * gap;
        b.z = o.z + (dz / d) * gap;
        hit = true;
      }
    }
  }
  return hit;
}

const isWater = (x: number, z: number) => heightAt(x, z) < WATER - 0.1;

export function stepWalker(
  b: Body,
  input: Input,
  camYaw: number,
  grid: Map<string, Obstacle[]>,
  dt: number,
) {
  remember(b);
  const amount = Math.min(1, Math.hypot(input.forward, input.left));
  if (amount > 0.05) {
    // Left of the camera is +90 degrees in yaw.
    const heading = camYaw + Math.atan2(input.left, input.forward);
    b.yaw += wrap(heading - b.yaw) * Math.min(1, dt * 12);
    const ahead = heightAt(b.x - Math.sin(heading), b.z - Math.cos(heading));
    const climb = clamp(1 - Math.max(0, ahead - heightAt(b.x, b.z)) * 0.6, 0.25, 1);
    b.speed += (amount * (input.run ? RUN : WALK) * climb - b.speed) * Math.min(1, dt * 10);
    const x = b.x - Math.sin(heading) * b.speed * dt;
    const z = b.z - Math.cos(heading) * b.speed * dt;
    if (!isWater(x, z)) {
      b.x = x;
      b.z = z;
    } else b.speed = 0;
  } else b.speed *= Math.exp(-12 * dt);
  collide(grid, b, 0.4);

  const ground = heightAt(b.x, b.z);
  const standing = b.y <= ground + 0.25 && b.vy <= 0;
  if (standing) {
    b.vy = input.action ? 5.6 : 0;
    b.y = ground;
  }
  if (!standing || b.vy > 0) {
    b.vy -= 15 * dt;
    b.y = Math.max(ground, b.y + b.vy * dt);
  }
}

/** Returns how hard it hit something, in m/s. */
export function stepCar(
  b: Body,
  forward: number,
  left: number,
  handbrake: boolean,
  max: number,
  grid: Map<string, Obstacle[]>,
  dt: number,
  power = 15,
) {
  remember(b);
  const fx = -Math.sin(b.yaw);
  const fz = -Math.cos(b.yaw);
  const before = heightAt(b.x, b.z);
  const slope =
    (heightAt(b.x + fx * 1.5, b.z + fz * 1.5) - heightAt(b.x - fx * 1.5, b.z - fz * 1.5)) / 3;
  const airborne = b.y > before + 0.35;

  if (!airborne) {
    if (forward > 0) b.speed += (b.speed < 0 ? 26 : power * (1 - b.speed / max)) * forward * dt;
    else if (forward < 0) b.speed += (b.speed > 0 ? 26 : 9 * (1 + b.speed / 8)) * forward * dt;
    b.speed -= slope * 7 * dt;
    b.speed *= Math.exp(-(handbrake ? 2.4 : forward === 0 ? 0.7 : 0.12) * dt);
    if (forward === 0 && Math.abs(b.speed) < 0.6) b.speed = 0;
    const grip =
      clamp(Math.abs(b.speed) / 8, 0, 1) * (1 - 0.45 * Math.min(1, Math.abs(b.speed) / max));
    b.yaw += left * 1.9 * grip * (handbrake ? 1.6 : 1) * Math.sign(b.speed) * dt;
  }

  let impact = 0;
  const x = b.x + fx * b.speed * dt;
  const z = b.z + fz * b.speed * dt;
  if (isWater(x, z)) {
    b.speed *= -0.2;
  } else {
    b.x = x;
    b.z = z;
    if (collide(grid, b, 1.2)) {
      impact = Math.abs(b.speed);
      b.speed *= impact > 4 ? -0.25 : 0;
    }
  }

  const ground = heightAt(b.x, b.z);
  if (airborne) {
    b.vy -= 18 * dt;
    b.y = Math.max(ground, b.y + b.vy * dt);
  } else {
    // Keep the climb rate, so cresting a hill at speed leaves the ground.
    const rise = (ground - before) / dt;
    const fall = b.vy - 18 * dt;
    if (fall > rise + 1.5) {
      b.vy = Math.min(fall, 8);
      b.y += b.vy * dt;
    } else {
      b.vy = Math.max(0, rise);
      b.y = ground;
    }
  }
  const lx = -Math.cos(b.yaw);
  const lz = Math.sin(b.yaw);
  const tilt = (heightAt(b.x - lx, b.z - lz) - heightAt(b.x + lx, b.z + lz)) / 2;
  const ease = Math.min(1, dt * (airborne ? 1.5 : 12));
  b.pitch += (Math.atan(slope) - b.pitch) * ease;
  b.roll += (Math.atan(tilt) - b.roll) * ease;
  return impact;
}

/** Boats float level, coast a long way, and stop at the beach. */
export function stepBoat(b: Vehicle, forward: number, left: number, dt: number) {
  const { max, power } = MODELS[b.model];
  remember(b);
  if (forward > 0) b.speed += power * (1 - b.speed / max) * forward * dt;
  else if (forward < 0) b.speed += (b.speed > 0 ? 14 : 6 * (1 + b.speed / 6)) * forward * dt;
  b.speed *= Math.exp(-(forward === 0 ? 0.5 : 0.08) * dt);
  if (forward === 0 && Math.abs(b.speed) < 0.3) b.speed = 0;
  const grip = clamp(Math.abs(b.speed) / 7, 0, 1);
  b.yaw += left * 1.25 * grip * Math.sign(b.speed) * dt;
  const x = b.x - Math.sin(b.yaw) * b.speed * dt;
  const z = b.z - Math.cos(b.yaw) * b.speed * dt;
  if (isWater(x, z)) {
    b.x = x;
    b.z = z;
  } else b.speed *= -0.15;
  b.y = WATER;
  const ease = Math.min(1, dt * 4);
  b.pitch += (clamp(b.speed / max, 0, 1) * 0.12 - b.pitch) * ease;
  b.roll += (left * grip * 0.22 - b.roll) * ease;
}

/** Nearest dry ground within reach of a boat, or null out at sea. */
function shoreNear(x: number, z: number) {
  for (let r = 2; r <= BOARD_BOAT; r += 1.5) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const sx = x + Math.cos(a) * r;
      const sz = z + Math.sin(a) * r;
      if (heightAt(sx, sz) > WATER) return { x: sx, z: sz };
    }
  }
  return null;
}

function onGround(p: Place, r = REACH): Target {
  return { x: p.x, y: p.y, z: p.z, r, air: false, label: p.name };
}

export function jobAt(index: number, places: Place[]): Job {
  const from = places[index % places.length];
  const to =
    places[(index + 1 + (Math.floor(index / places.length) % (places.length - 1))) % places.length];
  const far = Math.hypot(to.x - from.x, to.z - from.z);
  const crossing = from.island !== to.island;
  const kind = (["delivery", "hot", "survey"] as const)[index % 3];
  if (kind === "survey") {
    const targets = [0, 1, 2, 3].map((i): Target => {
      const a = index + i * 1.6;
      return {
        x: from.x + Math.cos(a) * 95,
        y: heightAt(from.x + Math.cos(a) * 95, from.z + Math.sin(a) * 95) + 24 + (i % 2) * 12,
        z: from.z + Math.sin(a) * 95,
        r: 16,
        air: true,
        label: `sky marker ${i + 1} of 4`,
      };
    });
    return { kind, title: "Survey flight", pay: 300, start: onGround(from), targets, limit: 120 };
  }
  if (kind === "hot") {
    const pay = 250 + Math.round(far);
    return {
      kind,
      title: "Unmarked cargo",
      pay,
      start: onGround(from),
      targets: [onGround(to)],
      limit: 0,
    };
  }
  return {
    kind,
    title: "Parcel run",
    pay: 80 + Math.round(far),
    start: onGround(from),
    targets: [onGround(to)],
    // Crossings include finding a boat or the plane on the way.
    limit: Math.round(crossing ? far / 4 + 75 : far / 6 + 25),
  };
}

export function createOpenWorld(
  places: Place[],
  moorings: Spot[],
  obstacles: Obstacle[],
  saved: { cash: number; jobIndex: number; owned?: ModelId[] },
): OpenWorld {
  const home = places[0];
  const garages = garagesFor(places);
  const owned = (saved.owned ?? []).filter(isForSale);
  return {
    ride: "plane",
    walker: makeBody(home.x, home.z, 0),
    ...freshVehicles(places, moorings, owned),
    owned,
    garages,
    driving: 0,
    patrols: [],
    camYaw: 0,
    camPitch: -0.2,
    heat: 0,
    cooling: 0,
    caught: 0,
    cash: saved.cash,
    jobIndex: saved.jobIndex,
    job: jobAt(saved.jobIndex, places),
    leg: -1,
    timeLeft: 0,
    message: "",
    messageFor: 0,
    places,
    moorings,
    obstacles: indexObstacles([...obstacles, ...garages.map((g) => ({ x: g.x, z: g.z, r: 3 }))]),
  };
}

function carAt(x: number, z: number, model: ModelId): Vehicle {
  const car = { ...makeBody(x, z, 0), model };
  // Let it settle onto the slope.
  for (let i = 0; i < 60; i++) stepCar(car, 0, 0, true, 1, new Map(), 1 / 60);
  return car;
}

function boatAt(spot: Spot, model: ModelId): Vehicle {
  return { ...makeBody(spot.x, spot.z, spot.yaw), y: WATER, py: WATER, model };
}

/** Water next to a mooring, still close enough to the beach to board. */
function berthBeside(m: Spot): Spot {
  for (const side of [1, -1]) {
    for (const out of [0, 2, 4, -2]) {
      const x = m.x - Math.cos(m.yaw) * 5 * side - Math.sin(m.yaw) * out;
      const z = m.z + Math.sin(m.yaw) * 5 * side - Math.cos(m.yaw) * out;
      if (isWater(x, z) && shoreNear(x, z)) return { x, z, yaw: m.yaw };
    }
  }
  return { x: m.x - Math.sin(m.yaw) * 6, z: m.z - Math.cos(m.yaw) * 6, yaw: m.yaw };
}

/** A jeep per island and a boat per mooring, plus everything bought, at the first village. */
function freshVehicles(places: Place[], moorings: Spot[], owned: ModelId[]) {
  const firsts = places.filter((p, i) => places.findIndex((q) => q.island === p.island) === i);
  const jeeps = firsts.map((p) => carAt(p.x - 4, p.z + 3, "jeep"));
  const boats = moorings.map((m) => boatAt(m, "boat"));
  const home = places[0];
  if (owned.includes("buggy")) jeeps.push(carAt(home.x - 4.5, home.z - 3, "buggy"));
  if (owned.includes("roadster")) jeeps.push(carAt(home.x + 1, home.z + 7, "roadster"));
  if (owned.includes("speedboat")) boats.push(boatAt(berthBeside(moorings[0]), "speedboat"));
  return { jeeps, boats };
}

function say(o: OpenWorld, text: string) {
  o.message = text;
  o.messageFor = 5;
}

function parkPlane(sim: Sim, x: number, z: number, yaw: number) {
  sim.x = x;
  sim.z = z;
  sim.y = Math.max(heightAt(x, z), WATER) + CLEARANCE;
  sim.vx = sim.vy = sim.vz = 0;
  sim.speed = 0;
  sim.agl = 0;
  sim.grounded = true;
  sim.yaw = yaw;
  sim.pitch = 0.06;
  sim.roll = 0;
  sim.yawRate = 0;
  sim.impact = 0;
}

/** Makes the plane fly like the best one owned. */
function fitPlane(o: OpenWorld, sim: Sim) {
  const model = MODELS[planeModel(o)];
  sim.maxSpeed = model.max;
  sim.thrust = model.power;
}

export function planeModel(o: OpenWorld): ModelId {
  return o.owned.includes("swift") ? "swift" : "plane";
}

/** Back to the first village on foot, with every vehicle returned to its place. */
export function goHome(o: OpenWorld, sim: Sim) {
  const p = o.places[0];
  const face = 0;
  o.ride = "foot";
  o.walker = makeBody(p.x, p.z, face);
  Object.assign(o, freshVehicles(o.places, o.moorings, o.owned));
  parkPlane(sim, p.x + 6, p.z + 1, face);
  fitPlane(o, sim);
  o.camYaw = face;
  o.camPitch = -0.2;
  o.patrols = [];
  o.heat = o.cooling = o.caught = 0;
  o.leg = -1;
}

export function currentTarget(o: OpenWorld): Target {
  return o.leg < 0 ? o.job.start : o.job.targets[o.leg];
}

export function playerAt(o: OpenWorld, sim: Sim) {
  if (o.ride === "foot") return o.walker;
  if (o.ride === "jeep") return o.jeeps[o.driving];
  if (o.ride === "boat") return o.boats[o.driving];
  return sim;
}

const flat = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

function nearest(from: { x: number; z: number }, list: Body[]) {
  let index = 0;
  let distance = Infinity;
  list.forEach((b, i) => {
    const d = flat(from, b);
    if (d < distance) {
      distance = d;
      index = i;
    }
  });
  return { index, distance };
}

/** What the use key would do now, or an empty string. */
export function promptFor(o: OpenWorld, sim: Sim) {
  if (o.ride === "foot") {
    const jeep = nearest(o.walker, o.jeeps).distance;
    const plane = flat(o.walker, sim);
    if (jeep < 4 && jeep <= plane) return "Drive";
    if (plane < 5) return "Fly";
    if (nearest(o.walker, o.boats).distance < BOARD_BOAT) return "Sail";
    return "";
  }
  if (o.ride === "jeep") return Math.abs(o.jeeps[o.driving].speed) < 6 ? "Get out" : "";
  if (o.ride === "boat") {
    const boat = o.boats[o.driving];
    return Math.abs(boat.speed) < 6 && shoreNear(boat.x, boat.z) ? "Go ashore" : "";
  }
  const landed = sim.grounded && sim.speed < 6 && !isWater(sim.x, sim.z);
  return landed ? "Get out" : "";
}

function interact(o: OpenWorld, sim: Sim) {
  const action = promptFor(o, sim);
  if (action === "Drive") {
    o.ride = "jeep";
    o.driving = nearest(o.walker, o.jeeps).index;
    o.camYaw = o.jeeps[o.driving].yaw;
  } else if (action === "Sail") {
    o.ride = "boat";
    o.driving = nearest(o.walker, o.boats).index;
    o.camYaw = o.boats[o.driving].yaw;
  } else if (action === "Go ashore") {
    const boat = o.boats[o.driving];
    const shore = shoreNear(boat.x, boat.z)!;
    boat.speed = 0;
    o.walker = makeBody(shore.x, shore.z, Math.atan2(boat.x - shore.x, boat.z - shore.z));
    o.camYaw = o.walker.yaw;
    o.camPitch = -0.2;
    o.ride = "foot";
  } else if (action === "Fly") {
    o.ride = "plane";
  } else if (action === "Get out") {
    const jeep = o.jeeps[o.driving];
    const from = o.ride === "jeep" ? jeep : sim;
    if (o.ride === "jeep") jeep.speed = 0;
    else parkPlane(sim, sim.x, sim.z, sim.yaw);
    const reach = o.ride === "jeep" ? 2.2 : 3;
    // Step out on whichever side is dry.
    const lx = -Math.cos(from.yaw) * reach;
    const lz = Math.sin(from.yaw) * reach;
    const side = isWater(from.x + lx, from.z + lz) ? -1 : 1;
    o.walker = makeBody(from.x + lx * side, from.z + lz * side, from.yaw);
    collide(o.obstacles, o.walker, 0.4);
    remember(o.walker);
    o.camYaw = from.yaw;
    o.camPitch = -0.2;
    o.ride = "foot";
  }
}

/** True when standing where a job is on offer. The patrol has to be gone first. */
export function jobOffered(o: OpenWorld, sim: Sim) {
  if (o.leg >= 0 || o.heat > 0 || (o.ride === "plane" && sim.agl > 3)) return false;
  return flat(playerAt(o, sim), o.job.start) < o.job.start.r + (o.ride === "plane" ? 8 : 2);
}

/** Index of the garage in reach, or -1. Garages stay shut while the patrol is hunting. */
export function garageAt(o: OpenWorld) {
  if (o.heat > 0 || (o.ride !== "foot" && o.ride !== "jeep")) return -1;
  const me = o.ride === "foot" ? o.walker : o.jeeps[o.driving];
  return o.garages.findIndex((g) => flat(me, g) < GARAGE_REACH);
}

/** Room to park near a garage: dry, level enough, and clear of everything else. */
function parkingSpot(o: OpenWorld, sim: Sim, garage: number, room: number) {
  const g = o.garages[garage];
  const others = [...o.jeeps, o.walker, sim];
  const solid = [...o.obstacles.values()].flat().filter((s) => flat(s, g) < 40);
  let best = { x: g.x + Math.sin(g.yaw) * 6, z: g.z + Math.cos(g.yaw) * 6 };
  let bestScore = Infinity;
  for (let far = 6; far <= 16; far += 2) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const spot = { x: g.x + Math.cos(a) * far, z: g.z + Math.sin(a) * far };
      if (isWater(spot.x, spot.z)) continue;
      if (others.some((b) => flat(b, spot) < room + 2)) continue;
      if (solid.some((s) => flat(s, spot) < room + s.r)) continue;
      const tilt =
        Math.abs(heightAt(spot.x + 2, spot.z) - heightAt(spot.x - 2, spot.z)) +
        Math.abs(heightAt(spot.x, spot.z + 2) - heightAt(spot.x, spot.z - 2));
      const score = far + tilt * 4;
      if (score < bestScore) {
        bestScore = score;
        best = spot;
      }
    }
  }
  return best;
}

/** Brings an owned vehicle to this village, or to its island's mooring. Returns what happened. */
export function bringVehicle(o: OpenWorld, sim: Sim, id: ModelId) {
  const garage = garageAt(o);
  const { kind, name } = MODELS[id];
  if (garage < 0 || !o.owned.includes(id)) return "";
  if (kind === "plane") {
    const spot = parkingSpot(o, sim, garage, 3.5);
    parkPlane(sim, spot.x, spot.z, o.garages[garage].yaw + Math.PI);
    fitPlane(o, sim);
    return `${name} parked near the garage.`;
  }
  if (kind === "boat") {
    const islands = [...new Set(o.places.map((p) => p.island))];
    const mooring = o.moorings[islands.indexOf(o.places[garage].island)];
    const rest = o.boats.filter((b) => b.model !== id);
    o.boats = [...rest, boatAt(berthBeside(mooring), id)];
    return `${name} waiting at the shore with the other boat.`;
  }
  if (o.ride === "jeep" && o.jeeps[o.driving].model === id) return "";
  const driven = o.jeeps[o.driving];
  const spot = parkingSpot(o, sim, garage, 2);
  o.jeeps = [...o.jeeps.filter((j) => j.model !== id), carAt(spot.x, spot.z, id)];
  if (o.ride === "jeep") o.driving = o.jeeps.indexOf(driven);
  return `${name} parked near the garage.`;
}

export function buyVehicle(o: OpenWorld, sim: Sim, id: ModelId) {
  const { price } = MODELS[id];
  if (garageAt(o) < 0 || !isForSale(id) || o.owned.includes(id) || o.cash < price) return "";
  o.cash -= price;
  o.owned = [...o.owned, id];
  return bringVehicle(o, sim, id);
}

function endJob(o: OpenWorld, paid: boolean) {
  if (paid) o.cash += o.job.pay;
  o.jobIndex++;
  o.job = jobAt(o.jobIndex, o.places);
  o.leg = -1;
}

function startJob(o: OpenWorld) {
  o.leg = 0;
  o.timeLeft = o.job.limit;
  if (o.job.kind === "hot") {
    o.heat = 2;
    o.cooling = 0;
    say(o, `The patrol wants this cargo. Lose them, then reach ${o.job.targets[0].label}.`);
  } else if (o.job.kind === "survey") say(o, "Take the plane and fly through the sky markers.");
  else say(o, `Take the parcel to ${o.job.targets[0].label}.`);
}

function stepJob(o: OpenWorld, sim: Sim, accept: boolean, dt: number) {
  if (o.leg < 0) {
    if (accept && jobOffered(o, sim)) startJob(o);
    return;
  }
  const me = playerAt(o, sim);
  const t = currentTarget(o);
  if (o.job.limit > 0) {
    o.timeLeft -= dt;
    if (o.timeLeft <= 0) {
      say(o, `Too late. ${o.job.title} failed.`);
      // Same job again: failing should not skip ahead.
      o.leg = -1;
      return;
    }
  }
  const near = t.air
    ? o.ride === "plane" && Math.hypot(me.x - t.x, me.y - t.y, me.z - t.z) < t.r
    : flat(me, t) < (o.ride === "plane" ? t.r + 8 : t.r) && (o.ride !== "plane" || sim.agl < 3);
  if (!near) return;
  if (o.job.kind === "hot" && o.heat > 0) return;
  if (o.leg < o.job.targets.length - 1) {
    o.leg++;
    return;
  }
  say(o, `${o.job.title} done. $${o.job.pay} earned.`);
  endJob(o, true);
}

function spawnPatrol(o: OpenWorld, me: { x: number; z: number }) {
  for (let i = 0; i < 24; i++) {
    const a = o.camYaw + (i % 2 ? 1 : -1) * i * 0.26 + o.patrols.length * 2;
    const x = me.x + Math.sin(a) * 45;
    const z = me.z + Math.cos(a) * 45;
    if (heightAt(x, z) < WATER + 0.6) continue;
    o.patrols.push({ ...makeBody(x, z, Math.atan2(x - me.x, z - me.z)), stuck: 0 });
    return;
  }
}

function stepPatrol(o: OpenWorld, sim: Sim, dt: number) {
  const me = playerAt(o, sim);
  const flying = o.ride === "plane" && sim.agl > 10;
  if (o.heat > 0 && !flying && o.patrols.length < o.heat) spawnPatrol(o, me);
  while (o.patrols.length > o.heat) o.patrols.pop();

  let closest = Infinity;
  for (const p of o.patrols) {
    const d = flat(p, me);
    closest = Math.min(closest, d);
    const turn = wrap(Math.atan2(p.x - me.x, p.z - me.z) - p.yaw);
    if (p.stuck > 0) {
      p.stuck -= dt;
      stepCar(p, -1, turn > 0 ? -1 : 1, false, PATROL_MAX, o.obstacles, dt);
      continue;
    }
    const gas = d < 5 ? -1 : Math.abs(turn) > 1.4 && p.speed > 9 ? -0.4 : 1;
    const hit = stepCar(p, gas, clamp(turn * 2, -1, 1), false, PATROL_MAX, o.obstacles, dt);
    if (d > 6 && (hit > 0.5 || p.speed < 0)) p.stuck = 0.9;
  }

  if (o.heat === 0) return;
  if (flying || closest > ESCAPE_DISTANCE) {
    o.cooling += dt;
    if (o.cooling >= ESCAPE_SECONDS) {
      o.cooling = 0;
      o.heat--;
      if (o.heat === 0) say(o, "You lost the patrol.");
    }
  } else o.cooling = 0;

  const slow = Math.abs(me.speed) < 6 || o.ride === "foot";
  if (!flying && closest < CATCH_DISTANCE && slow) o.caught += dt;
  else o.caught = Math.max(0, o.caught - dt);
  if (o.caught > CATCH_SECONDS) {
    const fine = Math.min(o.cash, 50 + Math.round(o.cash * 0.1));
    o.cash -= fine;
    goHome(o, sim);
    say(o, `Caught. The patrol took the cargo and fined you $${fine}.`);
  }
}

/** One fixed step. The flight sim itself is stepped by the caller while flying. */
export function stepOpenWorld(o: OpenWorld, sim: Sim, input: Input, dt: number) {
  if (o.messageFor > 0) o.messageFor -= dt;
  if (input.use) interact(o, sim);
  if (o.ride === "foot") stepWalker(o.walker, input, o.camYaw, o.obstacles, dt);
  else remember(o.walker);
  o.jeeps.forEach((jeep, i) => {
    if (o.ride === "jeep" && i === o.driving) {
      const { max, power } = MODELS[jeep.model];
      stepCar(jeep, input.forward, input.left, input.action, max, o.obstacles, dt, power);
    } else if (jeep.speed !== 0 || jeep.vy !== 0) {
      stepCar(jeep, 0, 0, true, MODELS[jeep.model].max, o.obstacles, dt);
    } else remember(jeep);
  });
  o.boats.forEach((boat, i) => {
    const mine = o.ride === "boat" && i === o.driving;
    if (mine || boat.speed !== 0)
      stepBoat(boat, mine ? input.forward : 0, mine ? input.left : 0, dt);
    else remember(boat);
  });
  stepJob(o, sim, input.accept, dt);
  stepPatrol(o, sim, dt);
}
