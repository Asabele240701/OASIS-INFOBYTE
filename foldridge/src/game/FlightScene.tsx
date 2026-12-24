import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Grid3x3, Monitor, Moon, Pause, Smartphone, Sparkles, Sun } from "lucide-react";
import { Vector3 } from "three";
import { BenchmarkPanel, SoftwareNotice, type BenchView } from "./BenchmarkPanel";
import { createBenchmark, recommend } from "./benchmark";
import { sim } from "./bootstrap";
import {
  applyMood,
  createWorld,
  graphicsName,
  pixelRatioFor,
  renderWorld,
  setQuality,
  setShadowMapSize,
  updateWorld,
  type World,
} from "./createWorld";
import { applyPose, writeForward } from "./pose";
import { createFrameLimiter, createGovernor } from "./perf";
import {
  QUALITY_LABEL,
  detectQuality,
  isQuality,
  isSoftwareRenderer,
  nextQuality,
  stepsFor,
  type Quality,
} from "./quality";
import { CharacterPanel } from "./CharacterPanel";
import { CHARACTERS, isCharacter, type CharacterId } from "./characters";
import { MORNING, advance, darkness, isNight, readClock, skipAhead } from "./daynight";
import { GaragePanel, type GarageView } from "./GaragePanel";
import { isForSale, type ModelId } from "./catalog";
import { MiniMap } from "./OpenHud";
import { createOpenScene } from "./openScene";
import {
  bringVehicle,
  buyVehicle,
  createOpenWorld,
  currentTarget,
  garageAt,
  goHome,
  jobOffered,
  planeModel,
  playerAt,
  promptFor,
  stepOpenWorld,
  type Input,
  type OpenWorld,
  type Ride,
} from "./openWorld";
import { findMoorings, findPlaces, garagesFor, housesFor } from "./places";
import { held, stepSim, type Sim } from "./sim";
import { WATER, heightAt, islandAt } from "./terrain";

const STORE = "foldridge-v1";
const PROGRESS = "foldridge-progress-v1";
const LOOK = 0.0024;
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
]);

type ControlMode = "pc" | "phone";
/** controls is null until the player picks one; until then it is guessed from the device. */
type Settings = {
  wireframe: boolean;
  /** Seconds into the day and night cycle. */
  clock: number;
  character: CharacterId;
  controls: ControlMode | null;
  /** null until the player picks; until then it is chosen from the graphics chip. */
  quality: Quality | null;
};

const DEFAULT_SETTINGS: Settings = {
  wireframe: false,
  clock: MORNING,
  character: "juno",
  controls: null,
  quality: null,
};

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as {
      wireframe?: unknown;
      clock?: unknown;
      character?: unknown;
      controls?: unknown;
      quality?: unknown;
    };
    return {
      wireframe: parsed.wireframe === true,
      clock: readClock(parsed.clock),
      character: isCharacter(parsed.character) ? parsed.character : "juno",
      controls: parsed.controls === "pc" || parsed.controls === "phone" ? parsed.controls : null,
      quality: isQuality(parsed.quality) ? parsed.quality : null,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadProgress() {
  const whole = (v: unknown) => (typeof v === "number" && v >= 0 ? Math.floor(v) : 0);
  try {
    const raw = JSON.parse(localStorage.getItem(PROGRESS) ?? "{}") as Record<string, unknown>;
    const owned = Array.isArray(raw.owned) ? [...new Set(raw.owned.filter(isForSale))] : [];
    return { cash: whole(raw.cash), jobIndex: whole(raw.jobIndex), owned };
  } catch {
    return { cash: 0, jobIndex: 0, owned: [] };
  }
}

function saveProgress(o: OpenWorld) {
  try {
    localStorage.setItem(
      PROGRESS,
      JSON.stringify({ cash: o.cash, jobIndex: o.jobIndex, owned: o.owned }),
    );
  } catch {
    /* private mode */
  }
}

/** Keys, touch stick and gamepad merged into one input for the open-island rules. */
function readInput(live: Sim, use: boolean, accept: boolean): Input {
  let forward = live.thrustAxis + live.padThrust;
  let left = live.steerAxis + live.padSteer;
  if (held(live, "KeyW", "ArrowUp")) forward += 1;
  if (held(live, "KeyS", "ArrowDown")) forward -= 1;
  if (held(live, "KeyA", "ArrowLeft")) left += 1;
  if (held(live, "KeyD", "ArrowRight")) left -= 1;
  if (live.steerOverride !== null) left = live.steerOverride;
  return {
    forward: clamp(forward, -1, 1),
    left: clamp(left, -1, 1),
    action: live.climb || live.padClimb || held(live, "Space"),
    run: live.descend || live.padDescend || held(live, "ShiftLeft", "ShiftRight"),
    use,
    accept,
  };
}

const RIDE_HELP: Record<Ride, string> = {
  foot: "WASD walk · Shift run · Space jump · E use",
  jeep: "W gas · S brake · A D steer · Space handbrake · E get out",
  boat: "W throttle · S slow · A D steer · E go ashore",
  plane: "Mouse aim · W thrust · A D turn · Space rise · Shift sink · E get out when landed",
};
/** Touch button labels; an empty label hides the button. */
const RIDE_BUTTONS: Record<Ride, [string, string]> = {
  foot: ["Jump", "Run"],
  jeep: ["Brake", ""],
  boat: ["", ""],
  plane: ["Rise", "Sink"],
};

function clock(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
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
          ["Move or drive", "W A S D"],
          ["Get in or out", "E"],
          ["Take a job", "T"],
          ["Buy vehicles", "B at a garage"],
          ["Run / sink", "Shift"],
          ["Jump / rise / handbrake", "Space"],
          ["Back to Saltmarsh", "R"],
        ]
      : [
          ["Look", "Drag the screen"],
          ["Move or drive", "Left stick"],
          ["Get in or out", "Button that appears"],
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
  const fpsRef = useRef<HTMLSpanElement>(null);
  const openRef = useRef<OpenWorld | null>(null);
  const useRequested = useRef(false);
  const acceptRequested = useRef(false);
  const cashRef = useRef<HTMLSpanElement>(null);
  const jobRef = useRef<HTMLParagraphElement>(null);
  const targetRef = useRef<HTMLParagraphElement>(null);
  const placeRef = useRef<HTMLParagraphElement>(null);
  const heatRef = useRef<HTMLParagraphElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const altRowRef = useRef<HTMLDivElement>(null);
  const autoQualityRef = useRef<Quality>("medium");
  const benchRef = useRef<ReturnType<typeof createBenchmark> | null>(null);

  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flying, setFlying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [night, setNight] = useState(false);
  const [quality, setQualityState] = useState<Quality>("medium");
  const [gpu, setGpu] = useState("");
  const [bench, setBench] = useState<BenchView | null>(null);
  const [ride, setRide] = useState<Ride>("foot");
  const [prompt, setPrompt] = useState("");
  const [offer, setOffer] = useState("");
  const [character, setCharacter] = useState<CharacterId>("juno");
  const [choosing, setChoosing] = useState(false);
  const choosingRef = useRef(false);
  const wearRef = useRef<((id: CharacterId, fine?: boolean) => void) | null>(null);
  const [atGarage, setAtGarage] = useState(false);
  const [garage, setGarage] = useState<GarageView | null>(null);
  const garageOpen = useRef(false);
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

  function chooseCharacter(next: CharacterId) {
    settingsRef.current = { ...settingsRef.current, character: next };
    setCharacter(next);
    wearRef.current?.(next, true);
    persist(settingsRef.current);
  }

  function showCharacters(open: boolean) {
    choosingRef.current = open;
    wearRef.current?.(character, open);
    setChoosing(open);
  }

  function chooseQuality(next: Quality) {
    settingsRef.current = { ...settingsRef.current, quality: next };
    setQualityState(next);
    persist(settingsRef.current);
  }

  function qualityRef(): Quality {
    return settingsRef.current.quality ?? autoQualityRef.current;
  }

  function startBenchmark() {
    benchRef.current = createBenchmark(performance.now());
    setBench({ phase: "running", quality: benchRef.current.quality });
  }

  function closeBenchmark() {
    benchRef.current = null;
    setBench(null);
  }

  function toggleNight() {
    settingsRef.current.clock = skipAhead(settingsRef.current.clock);
    setNight(isNight(settingsRef.current.clock));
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

  function showGarage(note = "") {
    const o = openRef.current;
    if (!o) return;
    const using = o.ride === "jeep" ? o.jeeps[o.driving].model : null;
    setGarage({ cash: o.cash, owned: o.owned, using, note });
  }

  /** The game waits while the garage is open. */
  function openGarage() {
    const o = openRef.current;
    if (!o || garageAt(o) < 0) return;
    garageOpen.current = true;
    showGarage();
    pauseFlight();
  }

  function shop(action: typeof buyVehicle, id: ModelId) {
    if (sim && openRef.current) showGarage(action(openRef.current, sim, id));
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
    if (openRef.current) goHome(openRef.current, sim);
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
    setNight(isNight(saved.clock));
    setCharacter(saved.character);

    const places = findPlaces();
    const houses = housesFor(places);
    let world: World;
    let startQuality: Quality;
    try {
      world = createWorld(host, places, [...houses, ...garagesFor(places)], "medium");
      const name = graphicsName(world);
      // The main pointer decides: a laptop with a touchscreen is not a phone.
      const phone = window.matchMedia("(pointer: coarse)").matches;
      autoQualityRef.current = detectQuality(name, phone);
      startQuality = qualityRef();
      setGpu(name);
      setQualityState(startQuality);
      setQuality(world, startQuality);
      applyMood(world, darkness(saved.clock));
      for (const mesh of world.terrain) {
        mesh.material = saved.wireframe ? world.wireMat : world.solidMat;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the view.");
      return;
    }

    const solid = houses.map((h) => ({ x: h.x, z: h.z, r: 2.9 * h.s }));
    const open = createOpenWorld(
      places,
      findMoorings(places),
      [...world.obstacles, ...solid],
      loadProgress(),
    );
    goHome(open, live);
    openRef.current = open;
    const openScene = createOpenScene(world.scene, houses, open, saved.character);
    wearRef.current = openScene.setCharacter;
    if (window.__controlsTest) {
      window.__controlsTest.open = open;
      window.__controlsTest.getYaw = () => playerAt(open, live).yaw;
      window.__controlsTest.getSpeed = () => playerAt(open, live).speed;
    }

    const canvas = world.renderer.domElement;
    canvasRef.current = canvas;
    const wind = createWind();
    windRef.current = wind;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Frame pacing: draw at most 60 fps, and step quality down (then back up) to hold it.
    const limiter = createFrameLimiter();
    let steps = stepsFor(startQuality);
    let perfLevel = 0;
    const governor = createGovernor(0, steps.length - 1);
    const applyPerf = () => setShadowMapSize(world, steps[perfLevel].shadowMapSize);

    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      const scale = steps[perfLevel].resolution;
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
    // Nothing is drawn for the first few callbacks, so they show the display's true refresh
    // rate. Measured while drawing, a slow GPU would look like a slow display.
    let calibrating = 12;
    // Previous sim state, so drawing can blend between 60 Hz sim steps instead of jumping.
    const prev = {
      x: live.x,
      y: live.y,
      z: live.z,
      yaw: live.yaw,
      pitch: live.pitch,
      roll: live.roll,
    };
    const hud = new Map<HTMLElement, string>();
    /** Only touches the DOM when a value changes; per-frame writes cost layout time. */
    const show = (el: HTMLElement | null, text: string) => {
      if (!el || hud.get(el) === text) return;
      hud.set(el, text);
      el.textContent = text;
    };
    let shownRide: Ride = open.ride;
    let shownPrompt = "";
    let shownOffer = "";
    let shownGarage = false;
    let shownPlane: ModelId = "plane";
    let savedKey = `${open.cash}|${open.jobIndex}|${open.owned}`;
    let lastLook = 0;
    let usePad = false;
    let acceptPad = false;
    let lastShot = "";
    const focus = new Vector3();
    let dark = darkness(saved.clock);
    let shownNight = isNight(saved.clock);
    let savedClock = saved.clock;
    let facing: number | null = null;
    let appliedWire = saved.wireframe;
    let appliedQuality = startQuality;
    let testing = false;
    const desired = new Vector3();
    const look = new Vector3();
    const forward = new Vector3();
    const step = 1 / 60;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const rafDelta = now - lastCallback;
      lastCallback = now;
      if (calibrating > 0) {
        calibrating--;
        governor.observe(rafDelta);
        last = now;
        return;
      }
      const draw = limiter.shouldRender(now);

      const state = `${live.flying}|${live.paused}|${document.hidden}`;
      if (state !== lastState) {
        lastState = state;
        governor.reset(now);
      }
      const test = benchRef.current;
      if (!test && governor.sample(now, rafDelta, draw)) {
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

      // The clock runs while you play. Skipping ahead with the button eases over a few seconds.
      if (live.flying && !live.paused && !benchRef.current) {
        settingsRef.current.clock = advance(settingsRef.current.clock, raw);
      }
      const clockNow = settingsRef.current.clock;
      const wantDark = darkness(clockNow);
      if (wantDark !== dark) {
        const most = raw / 3;
        dark += clamp(wantDark - dark, -most, most);
        applyMood(world, dark);
      }
      if (isNight(clockNow) !== shownNight) {
        shownNight = isNight(clockNow);
        setNight(shownNight);
      }
      if (Math.abs(clockNow - savedClock) > 10) {
        savedClock = clockNow;
        persist(settingsRef.current);
      }
      if (test) {
        const was = test.quality;
        test.frame(now);
        if (test.done) {
          benchRef.current = null;
          setBench({
            phase: "done",
            results: test.results,
            best: recommend(test.results, governor.target),
            gpu: graphicsName(world),
            size: `${canvas.clientWidth} × ${canvas.clientHeight}`,
          });
        } else if (test.quality !== was) {
          setBench({ phase: "running", quality: test.quality });
        }
      }
      const running = benchRef.current;
      const wantQuality = running ? running.quality : qualityRef();
      // The test always measures a preset at full strength, so it also resets the level.
      if (wantQuality !== appliedQuality || Boolean(running) !== testing) {
        testing = Boolean(running);
        appliedQuality = wantQuality;
        steps = stepsFor(appliedQuality);
        perfLevel = 0;
        governor.configure(now, 0, steps.length - 1);
        setQuality(world, appliedQuality);
        applyPerf();
        resize();
      }
      if (settingsRef.current.wireframe !== appliedWire) {
        appliedWire = settingsRef.current.wireframe;
        for (const mesh of world.terrain) {
          mesh.material = appliedWire ? world.wireMat : world.solidMat;
        }
      }

      const playing = live.flying && !live.paused && !running;
      if (playing) {
        // Any way of resuming also leaves the garage.
        if (garageOpen.current) {
          garageOpen.current = false;
          setGarage(null);
        }
        pollPad(live);
        const pressed = Boolean(navigator.getGamepads?.()[0]?.buttons[3]?.pressed);
        if (pressed && !usePad) useRequested.current = true;
        usePad = pressed;
        const accepted = Boolean(navigator.getGamepads?.()[0]?.buttons[2]?.pressed);
        if (accepted && !acceptPad) acceptRequested.current = true;
        acceptPad = accepted;
        if (open.ride !== "plane") {
          if (live.lookDx !== 0 || live.lookDy !== 0) lastLook = now;
          open.camYaw -= live.lookDx * LOOK;
          open.camPitch = clamp(open.camPitch - live.lookDy * LOOK, -1.1, 0.5);
          live.lookDx = 0;
          live.lookDy = 0;
          // Behind the wheel the camera drifts back behind the vehicle once the mouse rests.
          if (open.ride !== "foot" && now - lastLook > 900) {
            const body = playerAt(open, live);
            const off = Math.atan2(
              Math.sin(body.yaw - open.camYaw),
              Math.cos(body.yaw - open.camYaw),
            );
            const ease = 1 - Math.exp(-raw * (Math.abs(body.speed) > 1 ? 3 : 0));
            open.camYaw += off * ease;
            open.camPitch += (-0.16 - open.camPitch) * ease;
          }
        }
      }

      acc += raw;
      let simSteps = 0;
      while (acc >= step && simSteps < 5) {
        prev.x = live.x;
        prev.y = live.y;
        prev.z = live.z;
        prev.yaw = live.yaw;
        prev.pitch = live.pitch;
        prev.roll = live.roll;
        if (playing) {
          stepOpenWorld(
            open,
            live,
            readInput(live, useRequested.current, acceptRequested.current),
            step,
          );
          useRequested.current = false;
          acceptRequested.current = false;
          if (open.ride === "plane") stepSim(live, step);
        }
        acc -= step;
        simSteps++;
      }
      if (acc > step) acc = step;

      // Blend between the last two sim steps. A respawn teleports, so snap instead.
      const jumped = Math.abs(live.x - prev.x) + Math.abs(live.z - prev.z) > 20;
      const a = jumped || !playing ? 1 : clamp(acc / step, 0, 1);
      let rx = prev.x + (live.x - prev.x) * a;
      let ry = prev.y + (live.y - prev.y) * a;
      let rz = prev.z + (live.z - prev.z) * a;
      let ryaw = prev.yaw + (live.yaw - prev.yaw) * a;
      let rpitch = prev.pitch + (live.pitch - prev.pitch) * a;
      let rroll = prev.roll + (live.roll - prev.roll) * a;
      if (running) {
        // Speed test: the same lap over the island for every preset.
        const angle = (running.lapTime(now) / 1000) * 0.4;
        rx = Math.cos(angle) * 90;
        ry = 34;
        rz = Math.sin(angle) * 90;
        ryaw = Math.PI - angle;
        rpitch = -0.15;
        rroll = -0.3;
      }

      const title = !live.flying && !running;
      const inPlane = open.ride === "plane" || Boolean(running);
      if (inPlane && !live.paused) world.prop.rotation.z += Math.max(live.speed, 14) * raw * 0.9;

      applyPose(world.craft, ryaw, rpitch, rroll);
      world.craft.position.set(rx, ry, rz);
      openScene.update(a, playing ? raw : 0, now / 1000, playing, {
        x: world.camera.position.x,
        z: world.camera.position.z,
        height: canvas.height,
        dark,
        facing,
        sliding: held(live, "Space") || live.climb || live.padClimb,
      });

      const body = playerAt(open, live);
      let follow = 5.2;
      facing = null;
      if (title && choosingRef.current) {
        // Portrait: stand the character in the sun and turn them slowly. The panel covers the
        // left of a wide screen or the bottom of a tall one, so aim to the other side.
        const w = open.walker;
        const wide = canvas.clientWidth > canvas.clientHeight;
        facing = 0.75 + (reduce ? 0 : Math.sin(now * 0.0006) * 0.55);
        focus.set(w.x, w.y, w.z);
        const dist = wide ? 2.6 : 4.4;
        desired.set(w.x + Math.sin(0.75) * dist, w.y + 1.35, w.z + Math.cos(0.75) * dist);
        look.set(w.x, w.y + (wide ? 0.95 : 0.45), w.z);
        if (wide) {
          look.x -= Math.cos(0.75) * 0.75;
          look.z += Math.sin(0.75) * 0.75;
        }
        follow = 1000;
      } else if (title) {
        // Slow turn around the first village.
        const p = places[0];
        const angle = 2.4 + (reduce ? 0 : now * 0.00006);
        focus.set(p.x, p.y, p.z);
        desired.set(p.x + Math.sin(angle) * 34, p.y + 19, p.z + Math.cos(angle) * 34);
        look.set(p.x, p.y + 1, p.z);
      } else if (inPlane) {
        writeForward(ryaw, rpitch, forward);
        focus.set(rx, ry, rz);
        desired.copy(focus).addScaledVector(forward, -(8.8 + Math.min(3.2, live.speed * 0.05)));
        desired.y += 2.8;
        look.set(rx, ry + 0.45, rz).addScaledVector(forward, 6);
      } else {
        const b = open.ride === "foot" ? open.walker : (body as typeof open.walker);
        const foot = open.ride === "foot";
        focus.set(b.px + (b.x - b.px) * a, b.py + (b.y - b.py) * a, b.pz + (b.z - b.pz) * a);
        const dist = foot ? 4.2 : open.ride === "jeep" ? 6.4 : 9.5;
        writeForward(open.camYaw, open.camPitch, forward);
        look.set(focus.x, focus.y + (foot ? 1.55 : 1.35), focus.z);
        desired.copy(look).addScaledVector(forward, -dist);
        follow = foot ? 16 : 9;
      }
      const floor =
        Math.max(heightAt(desired.x, desired.z), WATER) +
        (inPlane || (title && !choosingRef.current) ? 1.5 : 0.6);
      if (desired.y < floor) desired.y = floor;
      if (inPlane && live.impact > 0) {
        desired.x += Math.sin(now * 0.05) * live.impact * 0.16;
        desired.y += Math.cos(now * 0.07) * live.impact * 0.08;
      }

      const shot = title ? (choosingRef.current ? "portrait" : "title") : running ? "test" : "play";
      // Cut between title, speed test and play, and after a teleport; otherwise glide.
      if (shot !== lastShot || world.camera.position.distanceToSquared(desired) > 60 * 60) {
        lastShot = shot;
        world.camera.position.copy(desired);
      } else {
        const k = 1 - Math.exp(-follow * Math.max(raw, 0.001));
        world.camera.position.lerp(desired, k);
      }
      world.camera.lookAt(look);

      updateWorld(world, focus, reduce ? 0 : now / 1000);
      const speed = Math.abs(body.speed);
      wind.setSpeed(speed, playing);

      show(spdRef.current, String(Math.round(speed)));
      show(altRef.current, String(Math.round(live.agl)));
      show(altLabelRef.current, live.grounded ? "Surface" : "Altitude");
      if (altRowRef.current) altRowRef.current.hidden = open.ride !== "plane";
      const target = currentTarget(open);
      const away = Math.round(Math.hypot(target.x - body.x, target.z - body.z));
      const timer = open.leg >= 0 && open.job.limit > 0 ? ` · ${clock(open.timeLeft)}` : "";
      show(cashRef.current, `$${open.cash.toLocaleString("en-US")}`);
      show(jobRef.current, `${open.job.title} · $${open.job.pay}`);
      show(
        targetRef.current,
        `${open.leg < 0 ? "Pick up at" : "Go to"} ${target.label} · ${away} m${timer}`,
      );
      show(placeRef.current, islandAt(body.x, body.z));
      show(heatRef.current, open.heat > 0 ? `Patrol alert ${"★".repeat(open.heat)}` : "");
      show(messageRef.current, open.messageFor > 0 ? open.message : "");
      if (messageRef.current) messageRef.current.hidden = !playing || open.messageFor <= 0;
      if (open.ride !== shownRide) {
        shownRide = open.ride;
        setRide(shownRide);
      }
      const nextPrompt = playing ? promptFor(open, live) : "";
      if (nextPrompt !== shownPrompt) {
        shownPrompt = nextPrompt;
        setPrompt(nextPrompt);
      }
      const nextOffer = playing && jobOffered(open, live) ? open.job.title : "";
      if (nextOffer !== shownOffer) {
        shownOffer = nextOffer;
        setOffer(nextOffer);
      }
      const nextGarage = playing && garageAt(open) >= 0;
      if (nextGarage !== shownGarage) {
        shownGarage = nextGarage;
        setAtGarage(nextGarage);
      }
      if (planeModel(open) !== shownPlane) {
        shownPlane = planeModel(open);
        world.livery.body.color.set(shownPlane === "swift" ? "#f2b01e" : "#ece8dc");
        world.livery.trim.color.set(shownPlane === "swift" ? "#14316b" : "#c8402a");
      }
      const key = `${open.cash}|${open.jobIndex}|${open.owned}`;
      if (key !== savedKey) {
        savedKey = key;
        saveProgress(open);
      }

      // A wider lens and blur at the edges sell speed.
      const rush = playing && open.ride !== "foot" ? clamp((speed - 12) / 34, 0, 1) : 0;
      const fov = 60 + rush * 18;
      if (Math.abs(world.camera.fov - fov) > 0.05) {
        world.camera.fov += (fov - world.camera.fov) * (1 - Math.exp(-raw * 3));
        world.camera.updateProjectionMatrix();
      }
      renderWorld(world, reduce ? 0 : rush);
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
      if (garageOpen.current) {
        if ((e.code === "KeyB" || e.code === "Escape") && !e.repeat) resumeFlight();
        return;
      }
      if (e.code === "KeyB" && !e.repeat && live.flying && !live.paused) {
        openGarage();
        return;
      }
      if (e.code === "KeyF" && !e.repeat) {
        const next = !settingsRef.current.wireframe;
        settingsRef.current = { ...settingsRef.current, wireframe: next };
        setWireframe(next);
        persist(settingsRef.current);
        return;
      }
      if (e.code === "KeyL" && !e.repeat) {
        settingsRef.current.clock = skipAhead(settingsRef.current.clock);
        setNight(isNight(settingsRef.current.clock));
        persist(settingsRef.current);
        return;
      }
      if (e.code === "KeyR" && !e.repeat && live.flying) {
        goHome(open, live);
        return;
      }
      if (e.code === "KeyT" && !e.repeat && live.flying && !live.paused) {
        acceptRequested.current = true;
        return;
      }
      if (e.code === "KeyE" && !e.repeat && live.flying && !live.paused) {
        useRequested.current = true;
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
        if (benchRef.current) closeBenchmark();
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
      openRef.current = null;
      world.dispose();
    };
    // Runs once: the functions it calls only read refs, so the first versions stay correct.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div ref={hostRef} className="absolute inset-0" data-ready={ready ? "true" : "false"} />

      <div className="hud-top pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start justify-between gap-3">
        {flying ? (
          <div className="pointer-events-none flex w-44 flex-col items-start gap-2 sm:w-56 [@media(max-height:480px)]:w-80 [@media(max-height:480px)]:flex-row">
            <MiniMap world={openRef} sim={sim} />
            <div className="w-full min-w-0 rounded-2xl border border-line bg-surface px-3 py-2">
              <p className="flex items-baseline justify-between gap-2">
                <span
                  ref={cashRef}
                  className="font-mono text-lg font-medium tabular-nums text-fg"
                />
                <span className="font-mono text-sm tabular-nums text-fg">
                  <span ref={spdRef}>0</span>
                  <span className="ml-1 font-sans text-xs text-muted">m/s</span>
                </span>
              </p>
              <div ref={altRowRef} hidden>
                <p className="flex items-baseline justify-between gap-2 text-xs text-muted">
                  <span ref={altLabelRef}>Altitude</span>
                  <span>
                    <span ref={altRef} className="font-mono text-sm tabular-nums text-fg">
                      0
                    </span>{" "}
                    m
                  </span>
                </p>
              </div>
              <p ref={jobRef} className="mt-1 text-sm font-medium text-fg" />
              <p ref={targetRef} className="text-xs text-muted tabular-nums" />
              <p ref={heatRef} className="text-sm font-medium text-fg" />
              <p className="mt-1 flex justify-between gap-2 text-xs text-muted tabular-nums">
                <span ref={placeRef} />
                <span>
                  <span ref={fpsRef}>60</span> fps
                </span>
              </p>
            </div>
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
            aria-label={`Graphics quality: ${QUALITY_LABEL[quality]}`}
            onClick={() => chooseQuality(nextQuality(quality))}
          >
            <Sparkles className="size-4" aria-hidden="true" />
            {QUALITY_LABEL[quality]}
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

      {flying && !paused ? (
        <div className="hud-bottom pointer-events-none absolute inset-x-0 bottom-32 z-10 flex flex-col items-center gap-2 sm:bottom-12">
          <p
            ref={messageRef}
            hidden
            role="status"
            className="max-w-md rounded-2xl bg-surface px-4 py-2 text-center text-sm text-fg"
          />
          {offer ? (
            <button
              type="button"
              className="press pointer-events-auto h-11 rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg"
              onClick={() => {
                acceptRequested.current = true;
              }}
            >
              {touch ? "" : "T · "}Take job: {offer}
            </button>
          ) : null}
          {atGarage ? (
            <button
              type="button"
              className="press pointer-events-auto h-11 rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg"
              onClick={openGarage}
            >
              {touch ? "" : "B · "}Garage
            </button>
          ) : null}
          {prompt ? (
            <button
              type="button"
              className="press pointer-events-auto h-11 rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg"
              onClick={() => {
                useRequested.current = true;
              }}
            >
              {touch ? prompt : `E · ${prompt}`}
            </button>
          ) : null}
        </div>
      ) : null}

      {flying && !paused && !touch ? (
        <p className="hud-bottom pointer-events-none absolute inset-x-0 bottom-0 z-10 text-center text-xs text-fg">
          <span className="inline-block rounded-full bg-surface px-3 py-2 text-muted">
            {RIDE_HELP[ride]}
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
            {RIDE_BUTTONS[ride][0] ? (
              <HoldButton
                label={RIDE_BUTTONS[ride][0]}
                onHold={(down) => {
                  if (sim) sim.climb = down;
                }}
              />
            ) : null}
            {RIDE_BUTTONS[ride][1] ? (
              <HoldButton
                label={RIDE_BUTTONS[ride][1]}
                onHold={(down) => {
                  if (sim) sim.descend = down;
                }}
              />
            ) : null}
          </div>
        </div>
      ) : null}

      {bench ? (
        <BenchmarkPanel
          view={bench}
          onUse={(best) => {
            chooseQuality(best);
            closeBenchmark();
          }}
          onClose={closeBenchmark}
        />
      ) : null}

      {!flying && choosing ? (
        <CharacterPanel
          value={character}
          onChange={chooseCharacter}
          onClose={() => showCharacters(false)}
        />
      ) : null}

      {!flying && !bench && !choosing ? (
        <div className="hud-bottom pointer-events-none absolute inset-0 z-20 flex items-end justify-center">
          <div className="overlay-card pointer-events-auto max-h-full w-full max-w-md overflow-auto rounded-3xl border border-line bg-surface p-4">
            <p className="text-xs font-medium tracking-widest text-muted uppercase">
              Open-island adventure
            </p>
            <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-fg sm:text-4xl">
              Foldridge
            </h1>
            <p className="mt-2 text-sm leading-normal text-muted">
              Four islands to explore on foot, by jeep, boat or plane. Follow the amber light to
              take paid jobs, and lose the patrol when the cargo is hot.
            </p>
            {error ? (
              <p className="mt-4 text-sm text-fg">{error}</p>
            ) : (
              <>
                <p className="mt-4 mb-2 text-xs font-medium text-muted">Controls</p>
                <ControlPicker value={controls} onChange={chooseControls} />
                <ControlsHelp mode={controls} />
                {isSoftwareRenderer(gpu) ? <SoftwareNotice /> : null}
                <button
                  type="button"
                  className="press mt-5 h-11 w-full rounded-lg bg-accent text-sm font-medium text-accent-fg"
                  onClick={start}
                >
                  Play
                </button>
                <button
                  type="button"
                  className="press mt-2 h-11 w-full rounded-lg border border-line bg-bg text-sm font-medium text-fg"
                  onClick={() => showCharacters(true)}
                >
                  Character: {CHARACTERS[character].name}
                </button>
                <button
                  type="button"
                  className="press mt-2 h-11 w-full rounded-lg border border-line bg-bg text-sm font-medium text-fg"
                  onClick={startBenchmark}
                >
                  Test graphics speed
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}

      {flying && paused && garage ? (
        <GaragePanel
          view={garage}
          onBuy={(id) => shop(buyVehicle, id)}
          onBring={(id) => shop(bringVehicle, id)}
          onClose={resumeFlight}
        />
      ) : null}

      {flying && paused && !garage ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-end justify-center p-4 sm:items-center">
          <div className="overlay-card pointer-events-auto w-full max-w-sm rounded-3xl border border-line bg-surface p-4">
            <h2 className="font-display text-2xl font-medium tracking-tight text-fg">Paused</h2>
            <p className="mt-1 text-sm text-muted">
              {touch ? "Resume to keep playing." : "Esc releases the mouse. Resume to look again."}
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
                Back to Saltmarsh
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
