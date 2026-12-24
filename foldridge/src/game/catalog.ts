/** Every vehicle in the game. Prices are 0 for the ones that are always available. */
export type ModelId = "jeep" | "boat" | "plane" | "buggy" | "roadster" | "speedboat" | "swift";
export type VehicleKind = "jeep" | "boat" | "plane";

export type Model = {
  kind: VehicleKind;
  name: string;
  about: string;
  price: number;
  /** Engine limits. Real top speed is lower on land and water because of drag. */
  max: number;
  power: number;
};

export const MODELS: Record<ModelId, Model> = {
  jeep: { kind: "jeep", name: "Island jeep", about: "", price: 0, max: 26, power: 15 },
  boat: { kind: "boat", name: "Fishing boat", about: "", price: 0, max: 30, power: 11 },
  plane: { kind: "plane", name: "Floatplane", about: "", price: 0, max: 46, power: 40 },
  buggy: {
    kind: "jeep",
    name: "Dune buggy",
    about: "Strong engine, good on steep hills.",
    price: 600,
    max: 34,
    power: 22,
  },
  speedboat: {
    kind: "boat",
    name: "Speedboat",
    about: "Makes crossings much shorter.",
    price: 1200,
    max: 46,
    power: 18,
  },
  roadster: {
    kind: "jeep",
    name: "Roadster",
    about: "The fastest thing on land.",
    price: 2000,
    max: 44,
    power: 26,
  },
  swift: {
    kind: "plane",
    name: "Swift floatplane",
    about: "Replaces your plane with a faster one.",
    price: 3500,
    max: 64,
    power: 56,
  },
};

export const FOR_SALE: ModelId[] = ["buggy", "speedboat", "roadster", "swift"];

export function isForSale(v: unknown): v is ModelId {
  return FOR_SALE.includes(v as ModelId);
}

/** Level top speed in m/s, where engine power and drag balance. */
export function topSpeed(id: ModelId) {
  const { kind, max, power } = MODELS[id];
  if (kind === "plane") return max;
  return Math.round(power / ((kind === "jeep" ? 0.12 : 0.08) + power / max));
}
