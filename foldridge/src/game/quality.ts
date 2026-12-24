/** Graphics presets, and the rules for choosing one. No three.js here, so it is unit tested. */
import { PERF_LEVELS } from "./perf.ts";

export type Quality = "high" | "medium" | "low";

export const QUALITIES: Quality[] = ["high", "medium", "low"];
export const QUALITY_LABEL: Record<Quality, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

export type Preset = {
  /** Highest device pixel ratio drawn, on narrow (phone) and wide screens. */
  pixelRatioNarrow: number;
  pixelRatioWide: number;
  /** Shadow map edge in texels; 0 draws no shadows. */
  shadowMapSize: number;
  /** Shadows reach this many metres from the plane. */
  shadowRange: number;
  /** Hills and clouds cast shadows too, not only the plane, trees and rocks. */
  sceneryShadows: boolean;
  waterSegments: number;
  /** Grass tufts around the camera. */
  grass: number;
  /** Side of the grassy square, in metres. */
  grassSpan: number;
  /** Film effects (glow, grading, speed blur); null draws straight to the screen. */
  effects: { samples: number; occlusion: boolean; shafts: boolean } | null;
};

export const PRESETS: Record<Quality, Preset> = {
  high: {
    pixelRatioNarrow: 1.75,
    pixelRatioWide: 2,
    shadowMapSize: 2048,
    shadowRange: 80,
    sceneryShadows: true,
    waterSegments: 160,
    grass: 30000,
    grassSpan: 62,
    effects: { samples: 4, occlusion: true, shafts: true },
  },
  // Built for integrated graphics (Intel UHD / Iris Xe) that share system memory.
  medium: {
    pixelRatioNarrow: 1.25,
    pixelRatioWide: 1,
    shadowMapSize: 1024,
    shadowRange: 45,
    sceneryShadows: false,
    waterSegments: 80,
    grass: 11000,
    grassSpan: 42,
    effects: { samples: 2, occlusion: false, shafts: false },
  },
  low: {
    pixelRatioNarrow: 1,
    pixelRatioWide: 1,
    shadowMapSize: 0,
    shadowRange: 45,
    sceneryShadows: false,
    waterSegments: 80,
    grass: 0,
    grassSpan: 42,
    effects: null,
  },
};

export type QualityStep = { resolution: number; shadowMapSize: number };

/**
 * The steps the frame-rate governor can take within a preset, best first. Steps that would
 * look the same (a smaller shadow map when shadows are off) are dropped, so none is wasted.
 */
export function stepsFor(quality: Quality): QualityStep[] {
  const steps: QualityStep[] = [];
  for (const level of PERF_LEVELS) {
    const step = {
      resolution: level.resolution,
      shadowMapSize: level.shadows
        ? Math.min(PRESETS[quality].shadowMapSize, level.shadowMapSize)
        : 0,
    };
    const prev = steps[steps.length - 1];
    if (prev?.resolution === step.resolution && prev.shadowMapSize === step.shadowMapSize) continue;
    steps.push(step);
  }
  return steps;
}

export function nextQuality(quality: Quality): Quality {
  return QUALITIES[(QUALITIES.indexOf(quality) + 1) % QUALITIES.length];
}

export function isQuality(value: unknown): value is Quality {
  return QUALITIES.includes(value as Quality);
}

/** True when the browser draws on the CPU because hardware acceleration is missing or off. */
export function isSoftwareRenderer(gpu: string) {
  return /llvmpipe|softpipe|swiftshader|software|basic render/i.test(gpu);
}

/** Starting preset for a device, from the graphics name the browser reports. */
export function detectQuality(gpu: string, phone: boolean): Quality {
  if (phone || isSoftwareRenderer(gpu)) return "low";
  if (/nvidia|geforce|quadro|\brtx\b|\bgtx\b|radeon (rx|pro)|\barc\b|apple m\d/i.test(gpu)) {
    return "high";
  }
  // Intel UHD / Iris, AMD integrated, and anything unrecognised.
  return "medium";
}
