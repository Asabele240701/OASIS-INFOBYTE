import { ISLANDS, WATER, bandHeight, drawnHeightAt as heightAt, type Island } from "./terrain.ts";

export type Place = { name: string; island: string; x: number; y: number; z: number };
export type House = { x: number; y: number; z: number; yaw: number; s: number };
export type Spot = { x: number; z: number; yaw: number };

/** Villages per island. The first two share an island, so the first jobs need no crossing. */
const VILLAGES: Record<string, string[]> = {
  Foldridge: ["Saltmarsh", "Highfold"],
  Emberholt: ["Cinder Row"],
  Longmere: ["Reedwick"],
  Skerry: ["Gannet Point"],
};
const SPACING = 75;

function roughness(x: number, z: number) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const h = heightAt(x + Math.cos(a) * 13, z + Math.sin(a) * 13);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return lo < WATER + 0.8 ? Infinity : hi - lo;
}

/** The flattest, lowest well-separated spots on one island, lowest first. */
function flatSpots(island: Island, count: number) {
  const spots: { x: number; y: number; z: number; rough: number }[] = [];
  const reach = island.radius * 0.8;
  for (let dx = -reach; dx <= reach; dx += 6) {
    for (let dz = -reach; dz <= reach; dz += 6) {
      const x = island.x + dx;
      const z = island.z + dz;
      const rough = roughness(x, z);
      if (rough === Infinity) continue;
      const y = heightAt(x, z);
      // Prefer green lowland near the shore over bare, slightly flatter hilltops.
      spots.push({ x, y, z, rough: rough + bandHeight(island, y) * 0.25 });
    }
  }
  spots.sort((a, b) => a.rough - b.rough);
  const picked: typeof spots = [];
  for (const s of spots) {
    if (picked.length === count) break;
    if (picked.every((p) => Math.hypot(p.x - s.x, p.z - s.z) >= SPACING)) picked.push(s);
  }
  return picked.sort((a, b) => a.y - b.y);
}

export function findPlaces(): Place[] {
  return ISLANDS.flatMap((island) => {
    const names = VILLAGES[island.name] ?? [];
    return flatSpots(island, names.length).map(({ x, y, z }, i) => ({
      name: names[i],
      island: island.name,
      x,
      y,
      z,
    }));
  });
}

/** A few houses around each place, leaving the middle open to park in. */
export function housesFor(places: Place[]): House[] {
  return places.flatMap((p, i) =>
    [0, 1, 2, 3].map((k) => {
      const a = i * 0.9 + k * 1.25;
      const x = p.x + Math.cos(a) * 15;
      const z = p.z + Math.sin(a) * 15;
      return {
        x,
        y: heightAt(x, z),
        z,
        yaw: Math.atan2(p.x - x, p.z - z),
        s: 0.9 + (k % 3) * 0.12,
      };
    }),
  );
}

export type Garage = { x: number; y: number; z: number; yaw: number };

/** One garage per village, on the flattest ground clear of the houses, facing the middle. */
export function garagesFor(places: Place[]): Garage[] {
  const houses = housesFor(places);
  return places.map((p) => {
    let best: Garage = { x: p.x, y: p.y, z: p.z, yaw: 0 };
    let bestStep = Infinity;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      for (let far = 11; far <= 18; far += 1) {
        const x = p.x + Math.cos(a) * far;
        const z = p.z + Math.sin(a) * far;
        if (houses.some((h) => Math.hypot(h.x - x, h.z - z) < 8.5)) continue;
        let lo = Infinity;
        let hi = -Infinity;
        for (let dx = -3; dx <= 3; dx += 1.5) {
          for (let dz = -3; dz <= 3; dz += 1.5) {
            const h = heightAt(x + dx, z + dz);
            lo = Math.min(lo, h);
            hi = Math.max(hi, h);
          }
        }
        if (lo < WATER + 0.6 || hi - lo >= bestStep) continue;
        bestStep = hi - lo;
        // Floor level with the highest ground under it, so no hillside pokes through.
        best = { x, y: hi, z, yaw: Math.atan2(p.x - x, p.z - z) };
      }
    }
    return best;
  });
}

/** One mooring per island: afloat just off the beach nearest its first village. */
export function findMoorings(places: Place[]): Spot[] {
  return ISLANDS.flatMap((island) => {
    const home = places.find((p) => p.island === island.name);
    if (!home) return [];
    let best: Spot | null = null;
    let bestFar = Infinity;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      for (let far = 10; far < bestFar && far < island.radius * 2; far += 1.5) {
        const x = home.x + Math.cos(a) * far;
        const z = home.z + Math.sin(a) * far;
        if (heightAt(x, z) > WATER - 0.35) continue;
        bestFar = far;
        // Bow out to sea.
        best = { x, z, yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) };
        break;
      }
    }
    return best ? [best] : [];
  });
}
