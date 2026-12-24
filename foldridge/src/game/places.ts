import { ISLANDS, VILLAGES, WATER, heightAt, roadDistance } from "./terrain.ts";

export type Place = { name: string; island: string; x: number; y: number; z: number };
export type House = { x: number; y: number; z: number; yaw: number; s: number };
export type Spot = { x: number; z: number; yaw: number };

export function findPlaces(): Place[] {
  return VILLAGES.map((v) => ({ ...v, y: heightAt(v.x, v.z) }));
}

/** Four houses round each green, clear of the road, leaving the middle open to park in. */
export function housesFor(places: Place[]): House[] {
  return places.flatMap((p, i) => {
    const houses: House[] = [];
    for (let n = 0; n < 48 && houses.length < 4; n++) {
      const a = i * 0.9 + (n / 48) * Math.PI * 2;
      const x = p.x + Math.cos(a) * 16;
      const z = p.z + Math.sin(a) * 16;
      if (roadDistance(x, z) < 8.5) continue;
      if (houses.some((h) => Math.hypot(h.x - x, h.z - z) < 11)) continue;
      const yaw = Math.atan2(p.x - x, p.z - z);
      houses.push({ x, y: heightAt(x, z), z, yaw, s: 0.95 + (houses.length % 3) * 0.08 });
    }
    return houses;
  });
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
        if (roadDistance(x, z) < 8) continue;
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
