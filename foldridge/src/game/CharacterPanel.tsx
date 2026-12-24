import { CHARACTERS, CHARACTER_IDS, type CharacterId } from "./characters";

export function CharacterPanel({
  value,
  onChange,
  onClose,
}: {
  value: CharacterId;
  onChange: (id: CharacterId) => void;
  onClose: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-end p-4 landscape:items-center landscape:pl-8">
      <div
        role="dialog"
        aria-label="Choose your character"
        className="overlay-card pointer-events-auto max-h-full w-full overflow-auto rounded-3xl border border-line bg-surface p-4 landscape:max-w-xs"
      >
        <h2 className="font-display text-2xl font-medium tracking-tight text-fg">
          Choose your character
        </h2>
        <div role="group" aria-label="Characters" className="mt-3 grid grid-cols-3 gap-2">
          {CHARACTER_IDS.map((id) => {
            const c = CHARACTERS[id];
            return (
              <button
                key={id}
                type="button"
                aria-pressed={id === value}
                className="press flex h-14 flex-col items-center justify-center gap-1.5 rounded-lg border border-line bg-bg text-sm font-medium text-fg aria-pressed:border-transparent aria-pressed:bg-accent aria-pressed:text-accent-fg"
                onClick={() => onChange(id)}
              >
                {c.name}
                <span className="flex h-1.5 w-10 overflow-hidden rounded-full" aria-hidden="true">
                  {[c.top.color, c.top.trim, c.legs.color].map((color) => (
                    <span key={color} className="flex-1" style={{ background: color }} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <p role="status" className="mt-3 min-h-10 text-sm text-muted">
          {CHARACTERS[value].about}
        </p>
        <button
          type="button"
          className="press mt-3 h-11 w-full rounded-lg bg-accent text-sm font-medium text-accent-fg"
          onClick={onClose}
        >
          Done
        </button>
      </div>
    </div>
  );
}
