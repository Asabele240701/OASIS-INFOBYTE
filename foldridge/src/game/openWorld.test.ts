import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bringVehicle,
  buyVehicle,
  createOpenWorld,
  currentTarget,
  garageAt,
  goHome,
  makeBody,
  promptFor,
  stepOpenWorld,
  type Input,
} from "./openWorld.ts";
import { FOR_SALE, MODELS, topSpeed, type ModelId } from "./catalog.ts";
import { findMoorings, findPlaces, housesFor } from "./places.ts";
import { createSim } from "./sim.ts";
import { ISLANDS, WATER, drawnHeightAt as heightAt } from "./terrain.ts";

const DT = 1 / 60;
const idle: Input = { forward: 0, left: 0, action: false, run: false, use: false, accept: false };
const places = findPlaces();
const moorings = findMoorings(places);

function setup(jobIndex = 0) {
  const sim = createSim();
  const o = createOpenWorld(places, moorings, [], { cash: 0, jobIndex });
  goHome(o, sim);
  const go = (input: Partial<Input>, seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) stepOpenWorld(o, sim, { ...idle, ...input }, DT);
  };
  const moveTo = (x: number, z: number) => {
    o.walker = makeBody(x, z, 0);
  };
  return { sim, o, go, moveTo };
}

test("islands are separated by open sea", () => {
  assert.equal(ISLANDS.length, 4);
  for (const a of ISLANDS) {
    for (const b of ISLANDS) {
      if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > a.radius + b.radius);
    }
  }
});

test("a village on every island, on dry land, houses included", () => {
  assert.equal(places.length, 5);
  assert.equal(new Set(places.map((p) => p.island)).size, 4);
  assert.equal(places[0].island, places[1].island, "first job needs no crossing");
  for (const p of places) assert.ok(p.y > WATER);
  for (const h of housesFor(places)) assert.ok(heightAt(h.x, h.z) > WATER);
});

test("walks where the camera looks, and runs faster", () => {
  const { o, go } = setup();
  o.camYaw = 0;
  const z = o.walker.z;
  go({ forward: 1 }, 1);
  const walked = z - o.walker.z;
  assert.ok(walked > 2, `${walked}`);
  const x = o.walker.x;
  go({ left: 1 }, 0.5);
  assert.ok(o.walker.x < x, "left of a north-facing camera is west");
  go({ forward: 1, run: true }, 1);
  assert.ok(o.walker.speed > 4.5);
});

test("nothing drives or walks into the sea", () => {
  for (let k = 0; k < 8; k++) {
    const { o, go } = setup();
    o.camYaw = (k / 8) * Math.PI * 2;
    go({ forward: 1, run: true }, 60);
    assert.ok(heightAt(o.walker.x, o.walker.z) > WATER - 0.5);
    o.ride = "jeep";
    o.jeeps[0] = { ...makeBody(places[0].x, places[0].z, o.camYaw), model: "jeep" };
    go({ forward: 1 }, 30);
    assert.ok(heightAt(o.jeeps[0].x, o.jeeps[0].z) > WATER - 0.5);
  }
});

test("gets in and out of the jeep and the plane", () => {
  const { sim, o, go, moveTo } = setup();
  moveTo(o.jeeps[0].x + 1, o.jeeps[0].z);
  assert.equal(promptFor(o, sim), "Drive");
  go({ use: true }, DT);
  assert.equal(o.ride, "jeep");
  go({ forward: 1 }, 2);
  assert.ok(o.jeeps[0].speed > 10);
  assert.equal(promptFor(o, sim), "", "not at speed");
  o.jeeps[0].speed = 0;
  go({ use: true }, DT);
  assert.equal(o.ride, "foot");
  moveTo(sim.x + 1, sim.z);
  go({ use: true }, DT);
  assert.equal(o.ride, "plane");
  sim.grounded = false;
  assert.equal(promptFor(o, sim), "", "not in the air");
});

test("a boat carries the player to another island", () => {
  const { sim, o, go, moveTo } = setup();
  assert.equal(o.boats.length, 4);
  for (const [i, b] of o.boats.entries()) {
    // Every mooring can be boarded from its beach.
    o.ride = "boat";
    o.driving = i;
    assert.equal(promptFor(o, sim), "Go ashore");
    go({ use: true }, DT);
    assert.equal(o.ride, "foot");
    assert.ok(heightAt(o.walker.x, o.walker.z) > WATER);
    assert.ok(Math.hypot(o.walker.x - b.x, o.walker.z - b.z) < 11);
  }
  moveTo(o.boats[0].x, o.boats[0].z);
  assert.equal(promptFor(o, sim), "Sail");
  go({ use: true }, DT);
  const boat = o.boats[0];
  const goal = ISLANDS[3];
  // Start clear of the bay, then steer straight for Skerry.
  boat.x = 180;
  boat.z = 190;
  boat.yaw = Math.atan2(boat.x - goal.x, boat.z - goal.z);
  go({ forward: 1 }, 12);
  assert.equal(promptFor(o, sim), "Go ashore");
  go({ use: true }, DT);
  assert.ok(Math.hypot(o.walker.x - goal.x, o.walker.z - goal.z) < goal.radius);
});

test("a parcel run pays on arrival, and fails when late", () => {
  const { o, go, moveTo } = setup(0);
  moveTo(o.job.start.x, o.job.start.z);
  go({}, 0.1);
  assert.equal(o.leg, -1, "nothing starts until it is accepted");
  go({ accept: true }, 0.1);
  assert.equal(o.leg, 0);
  const pay = o.job.pay;
  const t = currentTarget(o);
  moveTo(t.x, t.z);
  go({}, 0.1);
  assert.equal(o.cash, pay);
  assert.equal(o.jobIndex, 1);

  const late = setup(0);
  late.moveTo(late.o.job.start.x, late.o.job.start.z);
  late.go({ accept: true }, 0.1);
  late.moveTo(places[0].x + 30, places[0].z);
  late.go({}, late.o.job.limit + 1);
  assert.equal(late.o.leg, -1);
  assert.equal(late.o.cash, 0);
  assert.equal(late.o.jobIndex, 0);
});

test("unmarked cargo brings the patrol, which catches someone standing still", () => {
  const { o, go, moveTo } = setup(1);
  o.cash = 1000;
  moveTo(o.job.start.x, o.job.start.z);
  go({ accept: true }, 0.1);
  assert.equal(o.heat, 2);
  go({}, 0.1);
  assert.equal(o.patrols.length, 2);
  go({}, 40);
  assert.equal(o.heat, 0);
  assert.equal(o.cash, 850);
});

test("flying away loses the patrol", () => {
  const { sim, o, go, moveTo } = setup(1);
  moveTo(o.job.start.x, o.job.start.z);
  go({ accept: true }, 0.1);
  o.ride = "plane";
  sim.agl = 40;
  sim.y = 60;
  go({}, 17);
  assert.equal(o.heat, 0);
  assert.equal(o.patrols.length, 0);
  assert.equal(o.leg, 0, "still carrying the cargo");
});

/** Stand in front of a village's garage. */
function visit(o: ReturnType<typeof setup>["o"], i: number) {
  const g = o.garages[i];
  o.ride = "foot";
  o.walker = makeBody(g.x + Math.sin(g.yaw) * 5, g.z + Math.cos(g.yaw) * 5, 0);
}

test("buying takes the price once, and only with enough cash at a garage", () => {
  const { sim, o } = setup();
  o.cash = 599;
  assert.equal(buyVehicle(o, sim, "buggy"), "", "not at a garage");
  visit(o, 0);
  assert.equal(buyVehicle(o, sim, "buggy"), "", "too expensive");
  o.cash = 1300;
  assert.notEqual(buyVehicle(o, sim, "buggy"), "");
  assert.equal(buyVehicle(o, sim, "buggy"), "", "already owned");
  assert.equal(o.cash, 700);
  assert.equal(o.jeeps.length, 5);
  o.heat = 1;
  assert.equal(garageAt(o), -1, "shut during a chase");
});

test("owned vehicles can be brought to every village and used there", () => {
  const { sim, o, go } = setup();
  o.cash = 1e5;
  visit(o, 0);
  for (const id of FOR_SALE) assert.notEqual(buyVehicle(o, sim, id), "", id);
  for (let i = 0; i < places.length; i++) {
    for (const id of FOR_SALE) {
      visit(o, i);
      assert.notEqual(bringVehicle(o, sim, id), "");
      const { kind } = MODELS[id];
      const list = kind === "jeep" ? o.jeeps : kind === "boat" ? o.boats : [sim];
      const v = kind === "plane" ? sim : list.find((b) => (b as { model?: ModelId }).model === id)!;
      const wet = heightAt(v.x, v.z) < WATER;
      assert.equal(wet, kind === "boat", `${id} at ${places[i].name}`);
      if (kind !== "boat") {
        assert.ok(Math.hypot(v.x - o.garages[i].x, v.z - o.garages[i].z) < 20);
        assert.ok(
          o.garages.every((g) => Math.hypot(v.x - g.x, v.z - g.z) > 4),
          "not inside",
        );
      } else {
        o.ride = "boat";
        o.driving = o.boats.findIndex((b) => b.model === id);
        assert.equal(promptFor(o, sim), "Go ashore", places[i].name);
        go({ use: true }, DT);
        assert.equal(promptFor(o, sim), "Sail");
      }
    }
    assert.equal(o.jeeps.length, 6);
    assert.equal(o.boats.length, 5);
  }
});

test("delivering a car keeps the player in the one being driven", () => {
  const { sim, o } = setup();
  o.cash = 1e5;
  visit(o, 0);
  buyVehicle(o, sim, "buggy");
  buyVehicle(o, sim, "roadster");
  o.ride = "jeep";
  o.driving = o.jeeps.findIndex((j) => j.model === "roadster");
  o.jeeps[o.driving].x = o.walker.x;
  o.jeeps[o.driving].z = o.walker.z;
  bringVehicle(o, sim, "buggy");
  assert.equal(o.jeeps[o.driving].model, "roadster");
  assert.equal(bringVehicle(o, sim, "roadster"), "", "in use");
});

test("bought vehicles are faster, survive going home, and load from a save", () => {
  for (const id of FOR_SALE) assert.ok(topSpeed(id) > topSpeed(MODELS[id].kind) * 1.25, id);
  const sim = createSim();
  const o = createOpenWorld(places, moorings, [], { cash: 0, jobIndex: 0, owned: [...FOR_SALE] });
  goHome(o, sim);
  assert.equal(o.jeeps.length, 6);
  assert.equal(o.boats.length, 5);
  assert.equal(sim.maxSpeed, MODELS.swift.max);
});
