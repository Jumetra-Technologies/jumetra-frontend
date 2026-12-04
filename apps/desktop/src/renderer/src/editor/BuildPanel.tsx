import { useMemo, useState } from "react";
import { AlertTriangle, Loader2, Square, X } from "lucide-react";
import type { BuildResult, UploadResult } from "@kiungo/api";
import type { HardwareBoardId } from "@kiungo/core/hardware/boards";
import type { DetectedBoard } from "@kiungo/core/hardware/usb";
import type { Diagnostic, QuickFix } from "@kiungo/core/build";
import { cn } from "@kiungo/ui/cn";
import { SerialPanel } from "../hardware/SerialPanel";
import { invoke } from "../ipc";
import { LibrariesTab } from "./LibrariesTab";
import { ProblemRow } from "./ProblemRow";
import { UploadCard } from "./UploadCard";

export type BuildTab = "problems" | "libraries" | "output" | "serial";

export interface UploadState {
  status: "idle" | "building" | "uploading" | "done";
  result: UploadResult | null;
  target: { port: string; board: HardwareBoardId } | null;
  /** When the build or upload started (Date.now()), so a long one shows how long it has run. */
  startedAt?: number;
}


export interface BuildState {
  status: "idle" | "building" | "done";
  /** Seconds the current build has run, so a slow first build can say why. */
  slow: boolean;
  result: BuildResult | null;
  /** Files edited since the build: their problems may have moved, so they offer no fixes. */
  changed: Set<string>;
}

interface BuildPanelProps {
  projectPath: string;
  board: string;
  state: BuildState;
  tab: BuildTab;
  onTab: (tab: BuildTab) => void;
  onClose: () => void;
  /** Show the problem's line in the editor. */
  onReveal: (d: Diagnostic) => void;
  /** The text of a sketch file now, for fixes. */
  sourceOf: (file: string) => string | null;
  /** Make the fix in the editor, as one undo step. */
  onApplyFix: (fix: QuickFix) => void;
  /** Libraries changed: build again. */
  onLibrariesChanged: () => void;
  upload: UploadState;
  /** Upload again, as another board (the Nano's old bootloader). */
  onRetryUpload: (as?: HardwareBoardId) => void;
  /** Stop the build or upload that's running, and free the board's port. */
  onStop: () => void;
  /** The chosen board's port, if it's plugged in: where the serial monitor connects. */
  serialPort: string | null;
  boards: DetectedBoard[];
}

const bytes = (n: number) => n.toLocaleString("en-US");

/**
 * How much of a memory the program uses. For a Hybrid build, `kiungo` is the
 * part Kiungo's layer adds (HWT-02, HWT-04): drawn apart at the end of the
 * bar, so what the program needs alone stays readable (HWT-03).
 */
function Meter({ label, used, max, kiungo = 0, testId }: { label: string; used: number; max: number; kiungo?: number; testId: string }) {
  const share = max > 0 ? used / max : 0;
  const own = Math.max(0, used - kiungo);
  const tone = share > 1 ? "bg-danger" : share > 0.85 ? "bg-warning" : "bg-primary";
  const pct = (n: number) => `${Math.min(100, max > 0 ? (n / max) * 100 : 0)}%`;
  return (
    <div className="min-w-0 flex-1" data-testid={testId} title={kiungo ? `Your program ${bytes(own)} + Kiungo's Hybrid layer ${bytes(kiungo)} of ${bytes(max)} bytes` : `${bytes(used)} of ${bytes(max)} bytes`}>
      <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
        <span className="font-medium text-foreground">{label}</span>
        <span className="tabular-nums text-muted">
          {kiungo ? (
            <>
              {bytes(own)} + <span data-testid={`${testId}-kiungo`}>{bytes(kiungo)}</span> Kiungo / {bytes(max)} B
            </>
          ) : (
            <>
              {bytes(used)} / {bytes(max)} B · {Math.round(share * 100)}%
            </>
          )}
        </span>
      </div>
      <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-muted-bg" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={used}>
        <div className={cn("h-full", tone)} style={{ width: pct(own) }} />
        {kiungo ? <div className="h-full bg-[repeating-linear-gradient(135deg,var(--color-muted)_0_2px,transparent_2px_4px)]" style={{ width: pct(kiungo) }} /> : null}
      </div>
    </div>
  );
}

/** Under the code: the last build's problems, the sketch's libraries and the build log (EDT-05, BLD-02, BLD-04). */
export function BuildPanel({ projectPath, board, state, tab, onTab, onClose, onReveal, sourceOf, onApplyFix, onLibrariesChanged, upload, onRetryUpload, onStop, serialPort, boards }: BuildPanelProps) {
  const [adding, setAdding] = useState<string | null>(null);
  const [addMessage, setAddMessage] = useState<string | null>(null);
  const result = state.result;
  const diagnostics = useMemo(() => result?.diagnostics ?? [], [result]);
  const errors = diagnostics.filter((d) => d.severity === "error").length;

  const addLibrary = async (name: string) => {
    setAdding(name);
    setAddMessage(null);
    const change = await invoke("libraries:add", projectPath, name);
    setAdding(null);
    if (!change.ok) return setAddMessage(change.message);
    onLibrariesChanged();
  };

  const tabButton = (id: BuildTab, label: string, count?: number) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => onTab(id)}
      className={cn("h-full shrink-0 whitespace-nowrap border-b-2 px-2.5 text-[12px] font-medium", tab === id ? "border-primary text-foreground" : "border-transparent text-muted hover:text-foreground")}
      data-testid={`build-tab-${id}`}
    >
      {label}
      {count ? <span className={cn("ml-1.5 rounded-full px-1.5 text-[10.5px]", errors ? "bg-danger text-danger-foreground" : "bg-muted-bg text-muted")}>{count}</span> : null}
    </button>
  );

  return (
    <section className="flex h-full min-h-0 flex-col border-t border-border bg-surface" aria-label="Build" data-testid="build-panel">
      <div className="flex h-9 shrink-0 items-stretch border-b border-border px-1" role="tablist" aria-label="Build">
        {tabButton("problems", "Code problems", diagnostics.length)}
        {tabButton("libraries", "Libraries")}
        {tabButton("output", "Build log")}
        {tabButton("serial", "Serial monitor")}
        <span className="min-w-2 flex-1" />
        {/* In a narrow Code pane the tabs come first; the outcome is still read out, and shown as the problems count. */}
        <span className="flex min-w-0 items-center whitespace-nowrap px-2 text-[11.5px] text-muted @max-[620px]:sr-only" aria-live="polite" data-testid="build-status">
          {state.status === "building" ? (
            <>
              <Loader2 className="mr-1 size-3.5 animate-spin" aria-hidden />
              {state.slow ? "Building. The first build downloads the board package and libraries" : "Building"}
            </>
          ) : result ? (
            result.stopped === "cancelled" ? (
              "Build stopped"
            ) : result.ok ? (
              `Built in ${(result.durationMs / 1000).toFixed(1)} s`
            ) : errors ? (
              `${errors} ${errors === 1 ? "problem stops" : "problems stop"} the build`
            ) : (
              "Didn't build"
            )
          ) : null}
        </span>
        <button type="button" onClick={onClose} aria-label="Hide the build panel" className="my-auto flex size-7 items-center justify-center rounded-[7px] text-muted hover:bg-muted-bg hover:text-foreground">
          <X className="size-3.5" />
        </button>
      </div>

      {result?.flash && result.ram && (tab === "problems" || tab === "output") ? (
        <div className="flex shrink-0 gap-4 border-b border-border px-3 py-2" aria-label="Memory the program uses">
          <Meter label="Program (flash)" used={result.flash.used} max={result.flash.max} kiungo={result.overhead?.flash} testId="meter-flash" />
          <Meter label="Variables (RAM)" used={result.ram.used} max={result.ram.max} kiungo={result.overhead?.ram} testId="meter-ram" />
        </div>
      ) : null}
      {result?.overhead && result.ship && (tab === "problems" || tab === "output") ? (
        <p className="shrink-0 border-b border-border px-3 py-1.5 text-[11.5px] text-muted" data-testid="hybrid-note">
          A Hybrid build: Kiungo&apos;s layer, striped, lets the lab play the virtual parts. Without it your program uses {bytes(result.ship.flash.used)} bytes of program and {bytes(result.ship.ram.used)} of RAM, which is what the board runs when you upload it.
        </p>
      ) : null}

      {tab === "problems" ? (
        <div className="min-h-0 flex-1 overflow-y-auto" role="tabpanel" aria-label="Problems">
          <UploadCard upload={upload} onRetry={onRetryUpload} onStop={onStop} />
          {result?.message && result.stopped === "cancelled" ? (
            <p className="flex items-start gap-2 border-b border-border px-3 py-2 text-[12.5px] text-muted" aria-live="polite" data-testid="build-message">
              <Square className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {result.message}
            </p>
          ) : result?.message ? (
            <p role="alert" className="flex items-start gap-2 border-b border-border px-3 py-2 text-[12.5px] text-danger" data-testid="build-message">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {result.message}
            </p>
          ) : null}
          {addMessage ? (
            <p role="alert" className="flex items-start gap-2 border-b border-border px-3 py-2 text-[12.5px] text-danger">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {addMessage}
            </p>
          ) : null}
          {diagnostics.length ? (
            <ul>
              {diagnostics.map((d, i) => (
                <ProblemRow
                  key={`${d.file}:${d.line}:${d.column}:${i}`}
                  d={d}
                  all={diagnostics}
                  board={board}
                  stale={d.file ? state.changed.has(d.file) : false}
                  sourceOf={sourceOf}
                  onReveal={onReveal}
                  onApplyFix={onApplyFix}
                  onAddLibrary={(n) => void addLibrary(n)}
                  adding={adding}
                />
              ))}
            </ul>
          ) : result && !result.message ? (
            <p className="px-3 py-3 text-[12.5px] text-muted">No problems.</p>
          ) : !result && state.status !== "building" ? (
            <p className="px-3 py-3 text-[12.5px] text-muted">Build to check the code: problems show here and on their line.</p>
          ) : null}
        </div>
      ) : tab === "libraries" ? (
        <LibrariesTab projectPath={projectPath} onChanged={onLibrariesChanged} />
      ) : tab === "output" ? (
        <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap px-3 py-2 font-mono text-[11.5px] leading-[1.5] text-muted" role="tabpanel" aria-label="Build log" data-testid="build-log">
          {[result?.log, upload.result?.stage === "upload" ? upload.result.log : ""].filter(Boolean).join("\n\n") || (state.status === "building" ? "Building…" : "Nothing built yet.")}
        </pre>
      ) : null}
      {/* Kept mounted, so switching tabs doesn't disconnect the monitor. */}
      <div className={cn("min-h-0 flex-1 flex-col", tab === "serial" ? "flex" : "hidden")} role="tabpanel" aria-label="Serial monitor">
        <SerialPanel port={serialPort} boards={boards} />
      </div>
    </section>
  );
}
