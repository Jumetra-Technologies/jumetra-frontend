import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Square } from "lucide-react";
import { hardwareBoard, type HardwareBoardId } from "@kiungo/core/hardware/boards";
import type { UploadState } from "./BuildPanel";

/** Whole seconds since `since`, ticking while it's set. */
function useElapsed(since: number | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === undefined) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [since]);
  return since === undefined ? 0 : Math.max(0, Math.floor((now - since) / 1000));
}

/** How the last upload went (BLD-06): done, or what to try. */
export function UploadCard({ upload, onRetry, onStop }: { upload: UploadState; onRetry: (as?: HardwareBoardId) => void; onStop: () => void }) {
  const target = upload.target;
  const name = target ? (hardwareBoard(target.board)?.name ?? target.board) : "";
  const busy = upload.status === "building" || upload.status === "uploading";
  const seconds = useElapsed(busy ? upload.startedAt : undefined);
  if (busy) {
    return (
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-[12.5px] text-foreground" data-testid="upload-status">
        <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden />
        <span className="min-w-0 flex-1" aria-live="polite">
          {upload.status === "building" ? `Building for the ${name}…` : `Uploading to the ${name} on ${target?.port}…`}
          {seconds >= 5 ? <span className="text-muted"> {seconds} s</span> : null}
        </span>
        <button type="button" onClick={onStop} className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[7px] border border-border px-2.5 text-[12px] font-medium hover:bg-muted-bg" data-testid="upload-stop">
          <Square className="size-3" aria-hidden />
          Stop
        </button>
      </div>
    );
  }
  const result = upload.result;
  if (!result || result.stage === "build") return null;
  if (result.stopped === "cancelled") {
    return (
      <p className="flex items-center gap-2 border-b border-border px-3 py-2 text-[12.5px] text-muted" aria-live="polite" data-testid="upload-status">
        <Square className="size-3.5" aria-hidden />
        Upload stopped. The port is free, so you can upload again.
      </p>
    );
  }
  if (result.ok) {
    return (
      <p className="flex items-center gap-2 border-b border-border px-3 py-2 text-[12.5px] text-foreground" aria-live="polite" data-testid="upload-status">
        <CheckCircle2 className="size-3.5 text-success" aria-hidden />
        {`Uploaded to the ${name} on ${target?.port} in ${(result.durationMs / 1000).toFixed(1)} s. It's running now.${result.monitorReopened ? " The serial monitor reconnected." : ""}`}
      </p>
    );
  }
  const problem = result.problem;
  const retry = problem?.retryWith ? hardwareBoard(problem.retryWith) : undefined;
  return (
    <div role="alert" className="border-b border-border bg-[color-mix(in_srgb,var(--danger)_6%,var(--surface))] px-3 py-2.5" data-testid="upload-problem">
      <p className="flex items-start gap-2 text-[13px] font-medium text-foreground">
        <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-danger" aria-hidden />
        {problem?.title ?? "The upload didn't work"}
      </p>
      {problem?.steps.length ? (
        <ol className="mt-1.5 list-decimal space-y-0.5 pl-9 text-[12.5px] leading-[1.5] text-foreground">
          {problem.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : null}
      <div className="mt-2 flex gap-2 pl-5">
        {retry ? (
          <button type="button" onClick={() => onRetry(retry.id)} className="h-7 rounded-[7px] bg-primary px-2.5 text-[12px] font-medium text-primary-foreground hover:opacity-90" data-testid="upload-retry-as">
            Upload as {retry.name}
          </button>
        ) : null}
        <button type="button" onClick={() => onRetry()} className="h-7 rounded-[7px] border border-border px-2.5 text-[12px] font-medium hover:bg-muted-bg" data-testid="upload-retry">
          Try again
        </button>
      </div>
    </div>
  );
}
