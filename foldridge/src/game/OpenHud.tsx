import { useEffect, useRef, type RefObject } from "react";
import { currentTarget, playerAt, type OpenWorld } from "./openWorld";
import type { Sim } from "./sim";
import { WATER, heightAt } from "./terrain";

const SIZE = 144;
/** Metres from the player to the edge of the map. */
const RANGE = 170;
const SPAN = 1300;
const BASE = 520;

function drawBase() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = BASE;
  const g = canvas.getContext("2d");
  if (!g) return canvas;
  const image = g.createImageData(BASE, BASE);
  for (let j = 0; j < BASE; j++) {
    for (let i = 0; i < BASE; i++) {
      const h = heightAt((i / BASE - 0.5) * SPAN, (j / BASE - 0.5) * SPAN);
      const [r, gr, b] =
        h < WATER
          ? [24, 62, 72]
          : h < 2.2
            ? [203, 191, 166]
            : h < 12
              ? [86, 122, 62]
              : [139, 120, 92];
      image.data.set([r, gr, b, 255], (j * BASE + i) * 4);
    }
  }
  g.putImageData(image, 0, 0);
  return canvas;
}

/** Map with the player in the middle, turned so that up is where the camera looks. */
export function MiniMap({ world, sim }: { world: RefObject<OpenWorld | null>; sim: Sim | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!g || !sim) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    g.canvas.width = g.canvas.height = SIZE * ratio;
    const base = drawBase();
    const draw = () => {
      const o = world.current;
      if (!o) return;
      const me = playerAt(o, sim);
      const facing = o.ride === "plane" ? sim.yaw : o.camYaw;
      const scale = SIZE / 2 / RANGE;
      const cos = Math.cos(facing);
      const sin = Math.sin(facing);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.fillStyle = "rgb(24, 62, 72)";
      g.fillRect(0, 0, SIZE, SIZE);
      g.save();
      g.translate(SIZE / 2, SIZE / 2);
      g.rotate(facing);
      g.scale(scale, scale);
      g.drawImage(base, -SPAN / 2 - me.x, -SPAN / 2 - me.z, SPAN, SPAN);
      g.restore();

      const dot = (x: number, z: number, color: string, r: number, pin = false) => {
        let dx = (x - me.x) * scale;
        let dz = (z - me.z) * scale;
        const far = Math.hypot(dx, dz);
        const edge = SIZE / 2 - 9;
        if (far > edge) {
          if (!pin) return;
          dx *= edge / far;
          dz *= edge / far;
        }
        g.beginPath();
        g.arc(SIZE / 2 + dx * cos - dz * sin, SIZE / 2 + dx * sin + dz * cos, r, 0, Math.PI * 2);
        g.fillStyle = color;
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = "rgba(0, 0, 0, 0.7)";
        g.stroke();
      };
      for (const s of o.garages) dot(s.x, s.z, "#5fd39a", 3.5);
      for (const b of o.boats) dot(b.x, b.z, "#7fd1e0", 3);
      for (const j of o.jeeps) dot(j.x, j.z, "#e07a50", 3);
      if (o.ride !== "plane") dot(sim.x, sim.z, "#f4f1ea", 4);
      for (const p of o.patrols) dot(p.x, p.z, "#5b8dff", 4);
      const t = currentTarget(o);
      dot(t.x, t.z, "#ffb43a", 5.5, true);

      // The player always points up.
      g.beginPath();
      g.moveTo(SIZE / 2, SIZE / 2 - 8);
      g.lineTo(SIZE / 2 + 5.5, SIZE / 2 + 6);
      g.lineTo(SIZE / 2 - 5.5, SIZE / 2 + 6);
      g.closePath();
      g.fillStyle = "#ffffff";
      g.fill();
      g.stroke();
    };
    draw();
    const timer = window.setInterval(draw, 66);
    return () => window.clearInterval(timer);
  }, [world, sim]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label="Map"
      className="size-28 shrink-0 rounded-2xl border border-line sm:size-36 [@media(max-height:480px)]:size-24"
    />
  );
}
