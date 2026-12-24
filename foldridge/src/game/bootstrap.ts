import { createSim, type Sim } from "./sim";

export const sim: Sim | null = typeof window === "undefined" ? null : createSim();

if (typeof window !== "undefined" && sim) {
  const live = sim;
  window.__controlsTest = {
    getYaw: () => live.yaw,
    getSpeed: () => live.speed,
    setSteer: (v: number) => {
      live.steerOverride = v;
    },
    setKeys: (codes: string[]) => {
      live.keysOverride = new Set(codes);
      if (codes.length > 0) {
        live.flying = true;
        live.paused = false;
      }
    },
  };
}
