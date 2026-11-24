import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Grid3x3, Monitor, Moon, Pause, Smartphone, Sparkles, Sun } from "lucide-react";
import { Vector3 } from "three";
import { sim } from "./bootstrap";
import {
  applyMood,
  createWorld,
  pixelRatioFor,
  setQuality,
  setShadowMapSize,
  setShadows,
  updateWorld,
  type Quality,
  type World,
} from "./createWorld";
import { applyPose, writeForward } from "./pose";
import { PERF_LEVELS, createFrameLimiter, createGovernor } from "./perf";
import { resetSim, stepSim, type Sim } from "./sim";
import { WATER, heightAt } from "./terrain";

const STORE = "foldridge-v1";
const MOVE_KEYS = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
]);

type ControlMode = "pc" | "phone";
/** controls is null until the player picks one; until then it is guessed from the device. */
type Settings = {
  wireframe: boolean;
  night: boolean;
  controls: ControlMode | null;
  /** null until the player picks; phones start on low, computers on high. */
  quality: Quality | null;
};

const DEFAULT_SETTINGS: Settings = {
  wireframe: false,
  night: false,
  controls: null,
  quality: null,
};

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as {
      wireframe?: unknown;
      night?: unknown;
      controls?: unknown;
      quality?: unknown;
    };
    return {
      wireframe: parsed.wireframe === true,
      night: parsed.night === true,
      controls: parsed.controls === "pc" || parsed.controls === "phone" ? parsed.controls : null,
      quality: parsed.quality === "high" || parsed.quality === "low" ? parsed.quality : null,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function detectControls(): ControlMode {
  return window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0
    ? "phone"
    : "pc";
}

function ControlPicker({
  value,
  onChange,
}: {
  value: ControlMode;
  onChange: (mode: ControlMode) => void;
}) {
  const options: { mode: ControlMode; label: string; Icon: typeof Monitor }[] = [
    { mode: "pc", label: "PC", Icon: Monitor },
    { mode: "phone", label: "Smartphone", Icon: Smartphone },
  ];
  return (
    <div role="radiogroup" aria-label="Controls" className="grid grid-cols-2 gap-2">
      {options.map(({ mode, label, Icon }) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={value === mode}
          data-on={value === mode ? "true" : "false"}
          className="press inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-line bg-bg px-3 text-sm font-medium text-fg data-[on=true]:border-transparent data-[on=true]:bg-accent data-[on=true]:text-accent-fg"
          onClick={() => onChange(mode)}
        >
          <Icon className="size-4" aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}

function ControlsHelp({ mode }: { mode: ControlMode }) {
  const rows =
    mode === "pc"
      ? [
          ["Look", "Mouse"],
          ["Thrust", "W / S"],
          ["Turn", "A left, D right"],
          ["Rise / sink", "Space and Shift"],
          ["Wire / light", "F and L"],
          ["Respawn", "R, from pause"],
        ]
      : [
          ["Look", "Drag the screen"],
          ["Thrust / turn", "Left stick"],
          ["Rise / sink", "Rise and Sink buttons"],
          ["Pause", "Pause button"],
        ];
  return (
    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
      {rows.map(([term, desc]) => (
        <div key={term}>
          <dt className="text-muted">{term}</dt>
          <dd className="text-fg">{desc}</dd>
        </div>
      ))}
    </dl>
  );
}

function persist(settings: Settings) {
  try {
    localStorage.setItem(STORE, JSON.stringify(settings));
  } catch {
    /* private mode */
  }
}

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

function pollPad(live: Sim) {
  live.padSteer = 0;
  live.padThrust = 0;
  live.padClimb = false;
  live.padDescend = false;
  const pads = navigator.getGamepads?.();
  const pad = pads?.[0];
  if (!pad) return;
  const dead = 0.18;
  const lx = pad.axes[0] ?? 0;
  const ly = pad.axes[1] ?? 0;
  if (Math.abs(lx) > dead) live.padSteer = clamp(-lx, -1, 1);
  if (Math.abs(ly) > dead) live.padThrust = clamp(-ly, -1, 1);
  const rx = pad.axes[2] ?? 0;
  const ry = pad.axes[3] ?? 0;
  if (Math.abs(rx) > dead) live.lookDx += rx * 22;
  if (Math.abs(ry) > dead) live.lookDy += ry * 16;
  live.padClimb = Boolean(pad.buttons[0]?.pressed || pad.buttons[7]?.pressed);
  live.padDescend = Boolean(pad.buttons[1]?.pressed || pad.buttons[6]?.pressed);
}

function createWind() {
  let ctx: AudioContext | null = null;
  let gain: GainNode | null = null;
  return {
    unlock() {
      if (ctx) {
        void ctx.resume();
        return;
      }
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      ctx = new Ctor();
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1;
        last = last * 0.98 + white * 0.02;
        data[i] = clamp(last * 8, -1, 1);
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 480;
      gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start();
    },
    setSpeed(speed: number, active: boolean) {
      if (!gain || !ctx) return;
      const target = active ? Math.min(0.04, 0.008 + speed / 1400) : 0;
      gain.gain.setTargetAtTime(target, ctx.currentTime, 0.2);
    },
    suspend() {
      if (ctx && ctx.state === "running") void ctx.suspend();
    },
    resume() {
      if (ctx && ctx.state === "suspended") void ctx.resume();
    },
  };
}

function requestLock(canvas: HTMLCanvasElement) {
  try {
    const pending = canvas.requestPointerLock() as void | Promise<void>;
    if (pending && typeof pending.then === "function") void pending.catch(() => {});
  } catch {
    /* gesture rejected */
  }
}

function Stick({ onChange }: { onChange: (turn: number, thrust: number) => void }) {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const ptr = useRef<number | null>(null);

  function place(turn: number, thrust: number) {
    const knob = knobRef.current;
    if (!knob) return;
    const px = -turn * 32;
    const py = -thrust * 32;
    knob.style.transform = `translate(calc(-50% + ${px}px), calc(-50% + ${py}px))`;
  }

  function read(e: ReactPointerEvent<HTMLDivElement>) {
    const base = baseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    const max = rect.width * 0.34;
    const turn = clamp(-dx / max, -1, 1);
    const thrust = clamp(-dy / max, -1, 1);
    place(turn, thrust);
    onChange(turn, thrust);
  }

  return (
    <div
      ref={baseRef}
      className="relative size-28 touch-none rounded-full border border-line bg-surface"
      onPointerDown={(e) => {
        ptr.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        read(e);
      }}
      onPointerMove={(e) => {
        if (ptr.current !== e.pointerId) return;
        read(e);
      }}
      onPointerUp={(e) => {
        if (ptr.current !== e.pointerId) return;
        ptr.current = null;
        place(0, 0);
        onChange(0, 0);
      }}
      onPointerCancel={(e) => {
        if (ptr.current !== e.pointerId) return;
        ptr.current = null;
        place(0, 0);
        onChange(0, 0);
      }}
      role="slider"
      aria-label="Thrust and turn"
      aria-valuemin={-1}
      aria-valuemax={1}
    >
      <div
        ref={knobRef}
        className="stick-knob absolute top-1/2 left-1/2 size-12 rounded-full bg-accent"
      />
    </div>
  );
}

function HoldButton({ label, onHold }: { label: string; onHold: (down: boolean) => void }) {
  return (
    <button
      type="button"
      className="press h-12 min-w-16 rounded-lg border border-line bg-surface px-4 text-sm font-medium text-fg"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(true);
      }}
      onPointerUp={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
      onLostPointerCapture={() => onHold(false)}
    >
      {label}
    </button>
  );
}

export function FlightScene() {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const touchRef = useRef(false);
  const windRef = useRef<ReturnType<typeof createWind> | null>(null);
  const altRef = useRef<HTMLSpanElement>(null);
  const spdRef = useRef<HTMLSpanElement>(null);
  const altLabelRef = useRef<HTMLParagraphElement>(null);
  const meterRef = useRef<HTMLSpanElement>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);

  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flying, setFlying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [night, setNight] = useState(false);
  const [quality, setQualityState] = useState<Quality>("high");
  const [controls, setControlsState] = useState<ControlMode>("pc");
  const touch = controls === "phone";

  function releaseTouchInputs() {
    if (!sim) return;
    sim.steerAxis = 0;
    sim.thrustAxis = 0;
    sim.climb = false;
    sim.descend = false;
  }

  function chooseControls(mode: ControlMode) {
    touchRef.current = mode === "phone";
    settingsRef.current = { ...settingsRef.current, controls: mode };
    setControlsState(mode);
    persist(settingsRef.current);
    releaseTouchInputs();
    if (mode === "phone" && document.pointerLockElement) document.exitPointerLock();
  }

  function toggleWire() {
    const next = !settingsRef.current.wireframe;
    settingsRef.current = { ...settingsRef.current, wireframe: next };
    setWireframe(next);
    persist(settingsRef.current);
  }

  function toggleQuality() {
    const next: Quality = qualityRef() === "high" ? "low" : "high";
    settingsRef.current = { ...settingsRef.current, quality: next };
    setQualityState(next);
    persist(settingsRef.current);
  }

  function qualityRef(): Quality {
    return settingsRef.current.quality ?? (detectControls() === "phone" ? "low" : "high");
  }

  function toggleNight() {
    const next = !settingsRef.current.night;
    settingsRef.current = { ...settingsRef.current, night: next };
    setNight(next);
    persist(settingsRef.current);
  }

  function start() {
    if (!sim || error) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    sim.keysOverride = null;
    sim.steerOverride = null;
    sim.flying = true;
    sim.paused = false;
    setFlying(true);
    setPaused(false);
    windRef.current?.unlock();
    const canvas = canvasRef.current;
    if (canvas && !touchRef.current) requestLock(canvas);
  }

  function pauseFlight() {
    if (!sim?.flying) return;
    sim.paused = true;
    setPaused(true);
    releaseTouchInputs();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  function resumeFlight() {
    if (!sim) return;
    sim.paused = false;
    sim.flying = true;
    setPaused(false);
    setFlying(true);
    windRef.current?.unlock();
    const canvas = canvasRef.current;
    if (canvas && !touchRef.current) requestLock(canvas);
  }

  function respawn() {
    if (!sim) return;
    resetSim(sim);
    sim.paused = false;
    sim.flying = true;
    setPaused(false);
    setFlying(true);
  }

  useEffect(() => {
    const live = sim;
    const host = hostRef.current;
    if (!live || !host) return;

    const saved = loadSettings();
    settingsRef.current = saved;
    const mode = saved.controls ?? detectControls();
    touchRef.current = mode === "phone";
    setControlsState(mode);
    setWireframe(saved.wireframe);
    setNight(saved.night);
    const startQuality = qualityRef();
    setQualityState(startQuality);

    let world: World;
    try {
      world = createWorld(host, live, startQuality);
      applyMood(world, saved.night);
      world.terrain.material = saved.wireframe ? world.wireMat : world.solidMat;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the view.");
      return;
    }

    const canvas = world.renderer.domElement;
    canvasRef.current = canvas;
    const wind = createWind();
    windRef.current = wind;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Frame pacing: draw at most 60 fps, and step quality down (then back up) to hold it.
    const limiter = createFrameLimiter();
    const governor = createGovernor(touchRef.current || host.clientWidth < 800 ? 1 : 0);
    let perfLevel = governor.level;
    const applyPerf = () => {
      const lvl = PERF_LEVELS[perfLevel];
      setShadowMapSize(world, lvl.shadowMapSize);
      setShadows(world, world.quality === "high" && lvl.shadows);
    };

    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      const scale = PERF_LEVELS[perfLevel].resolution;
      world.renderer.setPixelRatio(pixelRatioFor(world.quality, w, scale));
      world.renderer.setSize(w, h, false);
      world.camera.aspect = w / h;
      world.camera.updateProjectionMatrix();
    };
    applyPerf();
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    let raf = 0;
    let acc = 0;
    let last = performance.now();
    let lastCallback = last;
    let lastState = "";
    // Previous sim state, so drawing can blend between 60 Hz sim steps instead of jumping.
    const prev = {
      x: live.x,
      y: live.y,
      z: live.z,
      yaw: live.yaw,
      pitch: live.pitch,
      roll: live.roll,
    };
    const hud = { alt: "", spd: "", label: "", meter: "" };
    let bootedCam = false;
    let appliedNight = saved.night;
    let appliedWire = saved.wireframe;
    let appliedQuality = startQuality;
    const desired = new Vector3();
    const look = new Vector3();
    const forward = new Vector3();
    const step = 1 / 60;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const rafDelta = now - lastCallback;
      lastCallback = now;
      const draw = limiter.shouldRender(now);

      const state = `${live.flying}|${live.paused}|${document.hidden}`;
      if (state !== lastState) {
        lastState = state;
        governor.reset(now);
      }
      if (governor.sample(now, rafDelta, draw)) {
        perfLevel = governor.level;
        applyPerf();
        resize();
      }
      if (!draw) return;
      if (fpsRef.current) {
        const text = String(Math.round(governor.fps));
        if (fpsRef.current.textContent !== text) fpsRef.current.textContent = text;
      }

      const raw = Math.min(0.1, (now - last) / 1000);
      last = now;

      if (settingsRef.current.night !== appliedNight) {
        appliedNight = settingsRef.current.night;
        applyMood(world, appliedNight);
      }
      const wantQuality = qualityRef();
      if (wantQuality !== appliedQuality) {
        appliedQuality = wantQuality;
        setQuality(world, appliedQuality);
        applyPerf();
        resize();
        governor.reset(now);
      }
      if (settingsRef.current.wireframe !== appliedWire) {
        appliedWire = settingsRef.current.wireframe;
        world.terrain.material = appliedWire ? world.wireMat : world.solidMat;
      }

      if (live.flying && !live.paused) pollPad(live);

      acc += raw;
      let steps = 0;
      while (acc >= step && steps < 5) {
        prev.x = live.x;
        prev.y = live.y;
        prev.z = live.z;
        prev.yaw = live.yaw;
        prev.pitch = live.pitch;
        prev.roll = live.roll;
        stepSim(live, step);
        acc -= step;
        steps++;
      }
      if (acc > step) acc = step;

      // Blend between the last two sim steps. A respawn teleports, so snap instead.
      const jumped = Math.abs(live.x - prev.x) + Math.abs(live.z - prev.z) > 20;
      const a = jumped ? 1 : clamp(acc / step, 0, 1);
      const rx = prev.x + (live.x - prev.x) * a;
      const ry = prev.y + (live.y - prev.y) * a;
      const rz = prev.z + (live.z - prev.z) * a;
      const ryaw = prev.yaw + (live.yaw - prev.yaw) * a;
      const rpitch = prev.pitch + (live.pitch - prev.pitch) * a;
      const rroll = prev.roll + (live.roll - prev.roll) * a;

      const title = !live.flying;
      if (!reduce) world.clouds.rotation.y += raw * 0.015;
      world.prop.rotation.z += (title ? 1.4 : Math.max(live.speed, 0.2)) * raw * 0.9;

      applyPose(world.craft, ryaw, rpitch, rroll);
      const bob = !reduce && title ? Math.sin(now * 0.001) * 0.22 : 0;
      world.craft.position.set(rx, ry + bob, rz);

      writeForward(ryaw, rpitch, forward);
      const dist = title ? 22 : 8.8 + Math.min(3.2, live.speed * 0.05);
      const lift = title ? 8.4 : 2.8;
      desired.set(rx, ry + bob, rz);
      desired.addScaledVector(forward, -dist);
      desired.y += lift;
      const floor = Math.max(heightAt(desired.x, desired.z), WATER) + 1.5;
      if (desired.y < floor) desired.y = floor;
      if (live.impact > 0) {
        desired.x += Math.sin(now * 0.05) * live.impact * 0.16;
        desired.y += Math.cos(now * 0.07) * live.impact * 0.08;
      }

      if (!bootedCam) {
        world.camera.position.copy(desired);
        bootedCam = true;
      } else {
        const k = 1 - Math.exp(-5.2 * Math.max(raw, 0.001));
        world.camera.position.lerp(desired, k);
      }

      look.set(rx, ry + (title ? -2.2 : 0.45), rz).addScaledVector(forward, title ? 18 : 6);
      world.camera.lookAt(look);

      updateWorld(world, world.craft.position, reduce ? 0 : now / 1000);
      wind.setSpeed(live.speed, live.flying && !live.paused);

      // Only touch the DOM when a value actually changes; per-frame writes cost layout time.
      const alt = String(Math.round(live.agl));
      const spd = String(Math.round(live.speed));
      const label = live.grounded ? "Surface" : "Altitude";
      const meter = `scaleX(${Math.min(1, live.speed / 46).toFixed(3)})`;
      if (altRef.current && hud.alt !== alt) altRef.current.textContent = hud.alt = alt;
      if (spdRef.current && hud.spd !== spd) spdRef.current.textContent = hud.spd = spd;
      if (altLabelRef.current && hud.label !== label) {
        altLabelRef.current.textContent = hud.label = label;
      }
      if (meterRef.current && hud.meter !== meter)
        meterRef.current.style.transform = hud.meter = meter;

      world.renderer.render(world.scene, world.camera);
    };
    raf = requestAnimationFrame(frame);
    setReady(true);

    const lookPtr = { id: -1, x: 0, y: 0, active: false };

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return;
      live.lookDx += e.movementX;
      live.lookDy += e.movementY;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && document.pointerLockElement) return;
      if (!live.flying || live.paused) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      lookPtr.active = true;
      lookPtr.id = e.pointerId;
      lookPtr.x = e.clientX;
      lookPtr.y = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!lookPtr.active || e.pointerId !== lookPtr.id) return;
      if (document.pointerLockElement) return;
      live.lookDx += e.clientX - lookPtr.x;
      live.lookDy += e.clientY - lookPtr.y;
      lookPtr.x = e.clientX;
      lookPtr.y = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId !== lookPtr.id) return;
      lookPtr.active = false;
    };

    const onClick = () => {
      if (!live.flying || touchRef.current) return;
      if (document.pointerLockElement) return;
      live.paused = false;
      setPaused(false);
      requestLock(canvas);
    };

    const onLock = () => {
      const locked = document.pointerLockElement === canvas;
      if (locked) {
        live.hadLock = true;
        live.paused = false;
        setPaused(false);
        setFlying(true);
      } else if (live.hadLock && live.flying) {
        live.paused = true;
        setPaused(true);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "KeyF" && !e.repeat) {
        const next = !settingsRef.current.wireframe;
        settingsRef.current = { ...settingsRef.current, wireframe: next };
        setWireframe(next);
        persist(settingsRef.current);
        return;
      }
      if (e.code === "KeyL" && !e.repeat) {
        const next = !settingsRef.current.night;
        settingsRef.current = { ...settingsRef.current, night: next };
        setNight(next);
        persist(settingsRef.current);
        return;
      }
      if (e.code === "KeyR" && !e.repeat && live.flying) {
        resetSim(live);
        return;
      }
      if (e.code === "Escape" && live.flying && !e.repeat && !document.pointerLockElement) {
        live.paused = true;
        setPaused(true);
        return;
      }
      if (!MOVE_KEYS.has(e.code)) return;
      if (live.flying && !live.paused) e.preventDefault();
      live.keys.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      live.keys.delete(e.code);
    };

    const clearKeys = () => {
      live.keys.clear();
      live.steerAxis = 0;
      live.thrustAxis = 0;
      live.climb = false;
      live.descend = false;
    };

    const onVis = () => {
      if (document.hidden) {
        clearKeys();
        wind.suspend();
      } else {
        wind.resume();
      }
    };

    const onContext = (e: Event) => e.preventDefault();

    document.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("click", onClick);
    canvas.addEventListener("contextmenu", onContext);
    document.addEventListener("pointerlockchange", onLock);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clearKeys);
    document.addEventListener("visibilitychange", onVis);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("contextmenu", onContext);
      document.removeEventListener("pointerlockchange", onLock);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearKeys);
      document.removeEventListener("visibilitychange", onVis);
      wind.suspend();
      canvasRef.current = null;
      world.dispose();
    };
  }, []);

  return (
    <>
      <div ref={hostRef} className="absolute inset-0" data-ready={ready ? "true" : "false"} />

      <div className="hud-top pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start justify-between gap-3">
        {flying ? (
          <div className="pointer-events-none min-w-32 rounded-2xl border border-line bg-surface px-3 py-2">
            <p ref={altLabelRef} className="text-xs font-medium text-muted">
              Altitude
            </p>
            <p className="font-mono text-lg leading-snug font-medium tabular-nums text-fg">
              <span ref={altRef}>0</span>
              <span className="ml-1 text-sm font-sans font-normal text-muted">m</span>
            </p>
            <p className="mt-1 text-xs font-medium text-muted">Speed</p>
            <p className="font-mono text-lg leading-snug font-medium tabular-nums text-fg">
              <span ref={spdRef}>0</span>
              <span className="ml-1 text-sm font-sans font-normal text-muted">m/s</span>
            </p>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-line">
              <span ref={meterRef} className="meter-fill block h-full w-full bg-fg" />
            </div>
            <p className="mt-2 text-xs text-muted tabular-nums">
              <span ref={fpsRef}>60</span> fps
            </p>
          </div>
        ) : (
          <div />
        )}

        <div className="pointer-events-auto flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="press inline-flex h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-fg data-[on=true]:border-transparent data-[on=true]:bg-accent data-[on=true]:text-accent-fg"
            aria-pressed={wireframe}
            data-on={wireframe ? "true" : "false"}
            onClick={toggleWire}
          >
            <Grid3x3 className="size-4" aria-hidden="true" />
            Wire
          </button>
          <button
            type="button"
            className="press inline-flex h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-fg data-[on=true]:border-transparent data-[on=true]:bg-accent data-[on=true]:text-accent-fg"
            aria-pressed={quality === "high"}
            aria-label={`Graphics quality: ${quality === "high" ? "high" : "low"}`}
            data-on={quality === "high" ? "true" : "false"}
            onClick={toggleQuality}
          >
            <Sparkles className="size-4" aria-hidden="true" />
            {quality === "high" ? "High" : "Low"}
          </button>
          <button
            type="button"
            className="press inline-flex h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-fg data-[on=true]:border-transparent data-[on=true]:bg-accent data-[on=true]:text-accent-fg"
            aria-pressed={night}
            data-on={night ? "true" : "false"}
            onClick={toggleNight}
          >
            {night ? (
              <Moon className="size-4" aria-hidden="true" />
            ) : (
              <Sun className="size-4" aria-hidden="true" />
            )}
            {night ? "Night" : "Day"}
          </button>
          {flying && !paused ? (
            <button
              type="button"
              className="press inline-flex h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm font-medium text-fg"
              onClick={pauseFlight}
            >
              <Pause className="size-4" aria-hidden="true" />
              Pause
            </button>
          ) : null}
        </div>
      </div>

      {flying && !paused && !touch ? (
        <p className="hud-bottom pointer-events-none absolute inset-x-0 bottom-0 z-10 text-center text-xs text-fg">
          <span className="inline-block rounded-full bg-surface px-3 py-2 text-muted">
            Mouse look · W thrust · A left D right · Space rise · F wire · L light
          </span>
        </p>
      ) : null}

      {flying && !paused && touch ? (
        <div className="hud-bottom pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-3">
          <div className="pointer-events-auto">
            <Stick
              onChange={(turn, thrust) => {
                if (!sim) return;
                sim.steerAxis = turn;
                sim.thrustAxis = thrust;
              }}
            />
          </div>
          <p className="pointer-events-none rounded-full bg-surface px-3 py-2 text-center text-xs text-muted">
            Drag to look
          </p>
          <div className="pointer-events-auto flex flex-col gap-2">
            <HoldButton
              label="Rise"
              onHold={(down) => {
                if (sim) sim.climb = down;
              }}
            />
            <HoldButton
              label="Sink"
              onHold={(down) => {
                if (sim) sim.descend = down;
              }}
            />
          </div>
        </div>
      ) : null}

      {!flying ? (
        <div className="hud-bottom pointer-events-none absolute inset-0 z-20 flex items-end justify-center">
          <div className="overlay-card pointer-events-auto max-h-full w-full max-w-md overflow-auto rounded-3xl border border-line bg-surface p-4">
            <p className="text-xs font-medium tracking-widest text-muted uppercase">
              Low-poly flight
            </p>
            <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-fg sm:text-4xl">
              Foldridge
            </h1>
            <p className="mt-2 text-sm leading-normal text-muted">
              A faceted island, colored by height. Look where you want to go, then thrust. The
              ground stops you.
            </p>
            {error ? (
              <p className="mt-4 text-sm text-fg">{error}</p>
            ) : (
              <>
                <p className="mt-4 mb-2 text-xs font-medium text-muted">Controls</p>
                <ControlPicker value={controls} onChange={chooseControls} />
                <ControlsHelp mode={controls} />
                <button
                  type="button"
                  className="press mt-5 h-11 w-full rounded-lg bg-accent text-sm font-medium text-accent-fg"
                  onClick={start}
                >
                  Start flight
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}

      {flying && paused ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-end justify-center p-4 sm:items-center">
          <div className="overlay-card pointer-events-auto w-full max-w-sm rounded-3xl border border-line bg-surface p-4">
            <h2 className="font-display text-2xl font-medium tracking-tight text-fg">Paused</h2>
            <p className="mt-1 text-sm text-muted">
              {touch ? "Resume to keep flying." : "Esc releases the mouse. Resume to look again."}
            </p>
            <p className="mt-4 mb-2 text-xs font-medium text-muted">Controls</p>
            <ControlPicker value={controls} onChange={chooseControls} />
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                className="press h-11 w-full rounded-lg bg-accent text-sm font-medium text-accent-fg"
                onClick={resumeFlight}
              >
                Resume
              </button>
              <button
                type="button"
                className="press h-11 w-full rounded-lg border border-line bg-bg text-sm font-medium text-fg"
                onClick={respawn}
              >
                Respawn
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
