/** Who you can play as. Looks only: everyone walks, drives and earns the same. */
export type CharacterId = "juno" | "kofi" | "mei" | "rafa" | "amara" | "sol";

export type HairStyle = "crop" | "afro" | "bun" | "waves" | "long" | "none";
export type Look = {
  name: string;
  about: string;
  skin: string;
  lips: string;
  eyes: string;
  hair: HairStyle;
  hairColor: string;
  beard?: boolean;
  /** Body shape, where 1 is average. */
  height: number;
  shoulders: number;
  waist: number;
  hips: number;
  bust: number;
  jaw: number;
  top: { color: string; trim: string; sleeves: "long" | "short"; open: boolean; hood: boolean };
  shirt: string;
  legs: { color: string; short: boolean };
  shoes: { color: string; sole: string };
  hat?: { kind: "cap" | "beanie"; color: string };
  pack?: string;
  glasses?: boolean;
  goggles?: boolean;
};

export const CHARACTERS: Record<CharacterId, Look> = {
  juno: {
    name: "Juno",
    about: "Island courier. Teal shell jacket, amber cap, pack always half full.",
    skin: "#b98262",
    lips: "#a05a4c",
    eyes: "#5a3a22",
    hair: "crop",
    hairColor: "#1f1510",
    height: 1,
    shoulders: 1,
    waist: 0.98,
    hips: 1,
    bust: 0,
    jaw: 1,
    top: { color: "#1f5058", trim: "#d9853a", sleeves: "long", open: false, hood: true },
    shirt: "#e8e2d4",
    legs: { color: "#2b3142", short: false },
    shoes: { color: "#b9b3a6", sole: "#f2efe8" },
    hat: { kind: "cap", color: "#a97c30" },
    pack: "#c4652c",
  },
  kofi: {
    name: "Kofi",
    about: "Third-generation fisher. Knows every sandbar around Longmere.",
    skin: "#5b3726",
    lips: "#6e3c32",
    eyes: "#2b1a10",
    hair: "crop",
    hairColor: "#120d0a",
    beard: true,
    height: 1.04,
    shoulders: 1.12,
    waist: 1.1,
    hips: 1.02,
    bust: 0,
    jaw: 1.12,
    top: { color: "#94752a", trim: "#8a6d14", sleeves: "long", open: true, hood: false },
    shirt: "#22364f",
    legs: { color: "#3a3f38", short: false },
    shoes: { color: "#3c2a1e", sole: "#1a1714" },
    hat: { kind: "beanie", color: "#6e2b25" },
  },
  mei: {
    name: "Mei",
    about: "Garage mechanic. Can name a rattle from across the bay.",
    skin: "#cf9d7d",
    lips: "#b8655c",
    eyes: "#2e1d14",
    hair: "bun",
    hairColor: "#15110f",
    height: 0.94,
    shoulders: 0.9,
    waist: 0.88,
    hips: 1,
    bust: 0.8,
    jaw: 0.9,
    top: { color: "#8a3527", trim: "#2a2a2c", sleeves: "short", open: true, hood: false },
    shirt: "#d8d4c8",
    legs: { color: "#4a5560", short: false },
    shoes: { color: "#6b4426", sole: "#26201b" },
    glasses: true,
  },
  rafa: {
    name: "Rafa",
    about: "Surf teacher. Reads the swell before the coffee is ready.",
    skin: "#c08a63",
    lips: "#a8604f",
    eyes: "#3f5a3a",
    hair: "waves",
    hairColor: "#6b4322",
    beard: true,
    height: 1.02,
    shoulders: 1.06,
    waist: 0.95,
    hips: 0.97,
    bust: 0,
    jaw: 1.04,
    top: { color: "#2b6786", trim: "#f0c987", sleeves: "short", open: true, hood: false },
    shirt: "#f3eee2",
    legs: { color: "#b48a5a", short: true },
    shoes: { color: "#d8d2c4", sole: "#f4f1ea" },
  },
  amara: {
    name: "Amara",
    about: "Bush pilot. Brown flight jacket, goggles, never late.",
    skin: "#7a4a30",
    lips: "#8a4038",
    eyes: "#2f1c12",
    hair: "afro",
    hairColor: "#1a110c",
    height: 0.98,
    shoulders: 0.93,
    waist: 0.88,
    hips: 1.04,
    bust: 0.9,
    jaw: 0.92,
    top: { color: "#5e3620", trim: "#c9b28a", sleeves: "long", open: true, hood: false },
    shirt: "#e6ddcb",
    legs: { color: "#5b5f45", short: false },
    shoes: { color: "#2a1c14", sole: "#15110e" },
    goggles: true,
  },
  sol: {
    name: "Sol",
    about: "Night-shift musician. Up at dusk, home with the fishing boats.",
    skin: "#dcae92",
    lips: "#c0706a",
    eyes: "#4b7890",
    hair: "long",
    hairColor: "#b9b4c4",
    height: 0.99,
    shoulders: 0.95,
    waist: 0.9,
    hips: 0.98,
    bust: 0.3,
    jaw: 0.94,
    top: { color: "#2a2733", trim: "#8f5fd0", sleeves: "long", open: false, hood: true },
    shirt: "#cfcbd8",
    legs: { color: "#17171c", short: false },
    shoes: { color: "#8f5fd0", sole: "#f0edf6" },
  },
};

export const CHARACTER_IDS = Object.keys(CHARACTERS) as CharacterId[];

export function isCharacter(value: unknown): value is CharacterId {
  return typeof value === "string" && Object.hasOwn(CHARACTERS, value);
}
