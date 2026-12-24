import { FOR_SALE, MODELS, topSpeed, type ModelId, type VehicleKind } from "./catalog";

export type GarageView = { cash: number; owned: ModelId[]; using: ModelId | null; note: string };

const BASE: Record<VehicleKind, ModelId> = { jeep: "jeep", boat: "boat", plane: "plane" };
const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

export function GaragePanel({
  view,
  onBuy,
  onBring,
  onClose,
}: {
  view: GarageView;
  onBuy: (id: ModelId) => void;
  onBring: (id: ModelId) => void;
  onClose: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-end justify-center p-4 sm:items-center">
      <div
        role="dialog"
        aria-label="Garage"
        className="overlay-card pointer-events-auto max-h-full w-full max-w-md overflow-auto rounded-3xl border border-line bg-surface p-4"
      >
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-2xl font-medium tracking-tight text-fg">Garage</h2>
          <p className="font-mono text-lg font-medium tabular-nums text-fg">{dollars(view.cash)}</p>
        </div>
        <p role="status" className="mt-1 text-sm text-muted">
          {view.note || "Anything you own can be brought to any village for free."}
        </p>
        <ul className="mt-3 divide-y divide-line">
          {FOR_SALE.map((id) => {
            const model = MODELS[id];
            const owned = view.owned.includes(id);
            const short = model.price - view.cash;
            const inUse = view.using === id;
            const label = inUse
              ? "In use"
              : owned
                ? "Bring here"
                : short > 0
                  ? `Need ${dollars(short)} more`
                  : `Buy ${dollars(model.price)}`;
            return (
              <li key={id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-fg">
                    {model.name}
                    <span className="ml-2 font-normal text-muted tabular-nums">
                      {owned ? "Owned" : dollars(model.price)}
                    </span>
                  </p>
                  <p className="text-xs text-muted">{model.about}</p>
                  <p className="text-xs text-muted tabular-nums">
                    {topSpeed(id)} m/s, up from {topSpeed(BASE[model.kind])}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={inUse || (!owned && short > 0)}
                  aria-label={`${model.name}: ${label}`}
                  className="press h-11 shrink-0 rounded-lg bg-accent px-3 text-sm font-medium text-accent-fg disabled:border disabled:border-line disabled:bg-bg disabled:text-muted"
                  onClick={() => (owned ? onBring(id) : onBuy(id))}
                >
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          className="press mt-2 h-11 w-full rounded-lg border border-line bg-bg text-sm font-medium text-fg"
          onClick={onClose}
        >
          Back to the game
        </button>
      </div>
    </div>
  );
}
