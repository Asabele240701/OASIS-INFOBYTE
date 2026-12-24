import type { OpenWorld } from "./openWorld";

export type ControlsProbe = {
  getYaw: () => number;
  getSpeed: () => number;
  setSteer?: (v: number) => void;
  setKeys?: (codes: string[]) => void;
  /** Live game state, for browser checks. */
  open?: OpenWorld;
};

declare global {
  interface Window {
    __controlsTest?: ControlsProbe;
  }
}
