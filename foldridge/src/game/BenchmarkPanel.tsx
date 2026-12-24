import { useState } from "react";
import type { BenchResult } from "./benchmark";
import { QUALITY_LABEL, isSoftwareRenderer, type Quality } from "./quality";

export type BenchView =
  | { phase: "running"; quality: Quality }
  | { phase: "done"; results: BenchResult[]; best: Quality; gpu: string; size: string };

export function BenchmarkPanel({
  view,
  onUse,
  onClose,
}: {
  view: BenchView;
  onUse: (quality: Quality) => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  if (view.phase === "running") {
    return (
      <div className="hud-bottom absolute inset-x-0 bottom-0 z-20 flex items-center justify-center gap-3">
        <p
          role="status"
          className="rounded-lg border border-line bg-surface px-4 py-3 text-sm text-fg"
        >
          Testing {QUALITY_LABEL[view.quality]}. The whole test takes about 20 seconds.
        </p>
        <button
          type="button"
          className="press h-11 rounded-lg border border-line bg-surface px-4 text-sm font-medium text-fg"
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    );
  }

  const { results, best, gpu, size } = view;
  const report = [
    "Foldridge speed test",
    `Graphics: ${gpu || "not reported"}`,
    `Window: ${size}`,
    ...results.map(
      (r) =>
        `${QUALITY_LABEL[r.quality]}: ${Math.round(r.average)} fps average, ${Math.round(r.slowest)} fps slowest`,
    ),
  ].join("\n");

  return (
    <div className="hud-bottom pointer-events-none absolute inset-0 z-20 flex items-end justify-center">
      <div className="overlay-card pointer-events-auto max-h-full w-full max-w-md overflow-auto rounded-3xl border border-line bg-surface p-4">
        <h2 className="font-display text-2xl font-medium tracking-tight text-fg">Speed test</h2>
        <p className="mt-1 text-sm break-words text-muted">
          {gpu || "Graphics chip not reported"}, {size}
        </p>
        {isSoftwareRenderer(gpu) ? <SoftwareNotice /> : null}
        <table className="mt-4 w-full text-left text-sm text-fg tabular-nums">
          <thead className="text-muted">
            <tr>
              <th className="py-1 font-medium">Graphics</th>
              <th className="py-1 text-right font-medium">Average</th>
              <th className="py-1 text-right font-medium">Slowest moments</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.quality} className="border-t border-line">
                <td className="py-2">{QUALITY_LABEL[r.quality]}</td>
                <td className="py-2 text-right">{Math.round(r.average)} fps</td>
                <td className="py-2 text-right">{Math.round(r.slowest)} fps</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            className="press h-11 w-full rounded-lg bg-accent text-sm font-medium text-accent-fg"
            onClick={() => onUse(best)}
          >
            Use {QUALITY_LABEL[best]}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="press h-11 rounded-lg border border-line bg-bg text-sm font-medium text-fg"
              onClick={() => {
                navigator.clipboard?.writeText(report).then(
                  () => setCopied(true),
                  () => setCopied(false),
                );
              }}
            >
              {copied ? "Copied" : "Copy results"}
            </button>
            <button
              type="button"
              className="press h-11 rounded-lg border border-line bg-bg text-sm font-medium text-fg"
              onClick={onClose}
            >
              Keep current
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SoftwareNotice() {
  return (
    <p className="mt-3 rounded-lg border border-line bg-bg p-3 text-sm leading-normal text-fg">
      Your browser isn't using the graphics chip, so the game will be slow. Turn on graphics
      acceleration in the browser's settings, then restart it.
    </p>
  );
}
