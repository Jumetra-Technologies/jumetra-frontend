import type { ReactNode } from "react";
import { Hammer, Loader2, Play, Search, Square, Upload, X } from "lucide-react";
import { shortcut } from "../ipc";

interface EditorToolbarProps {
  building: boolean;
  running: boolean;
  uploading: boolean;
  /** A board is plugged in and chosen. */
  plugged: boolean;
  port: string | null;
  /** Something is running that Stop can end. */
  canStop: boolean;
  stopTitle: string;
  onBuild: () => void;
  onRun: () => void;
  onUpload: () => void;
  onStop: () => void;
  onFind: () => void;
  onHide: () => void;
  /** The board picker, beside Upload. */
  picker: ReactNode;
}

const quiet = "inline-flex h-8 items-center gap-1.5 rounded-[8px] px-2.5 text-[12.5px] font-medium text-foreground hover:bg-muted-bg disabled:opacity-50";
const icon = "flex size-8 items-center justify-center rounded-[8px] text-muted hover:bg-muted-bg hover:text-foreground";

/** The run row (EDT-06): what you do with the code. Files live in the tab strip; save state and problems in the status bar. */
export function EditorToolbar({ building, running, uploading, plugged, port, canStop, stopTitle, onBuild, onRun, onUpload, onStop, onFind, onHide, picker }: EditorToolbarProps) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-2">
      <button type="button" onClick={onBuild} disabled={building} aria-label="Build" title={`Build: check the code and see how much memory it uses (${shortcut("B")})`} className={quiet} data-testid="editor-build">
        {building ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Hammer className="size-3.5" aria-hidden />}
        <span className="hidden @[560px]:inline">Build</span>
      </button>
      <button type="button" onClick={onRun} disabled={running} title={`Run your code (${shortcut("↵")})`} className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-primary px-2.5 text-[12.5px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40" data-testid="editor-run">
        <Play className="size-3.5" aria-hidden />
        Run
      </button>
      <button type="button" onClick={onUpload} disabled={uploading} aria-label="Upload" title={plugged ? `Upload to the board on ${port} (${shortcut("U")})` : "Plug in a board to upload"} className={quiet} data-testid="editor-upload">
        {uploading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Upload className="size-3.5" aria-hidden />}
        <span className="hidden @[560px]:inline">Upload</span>
      </button>
      {picker}
      <button type="button" onClick={onStop} disabled={!canStop} aria-label="Stop" title={stopTitle} className={quiet} data-testid="editor-stop">
        <Square className="size-3.5" aria-hidden />
        <span className="hidden @[560px]:inline">Stop</span>
      </button>
      <span className="flex-1" />
      <button type="button" onClick={onFind} title={`Find (${shortcut("F")})`} aria-label="Find" className={icon}>
        <Search className="size-4" aria-hidden />
      </button>
      <button type="button" onClick={onHide} title={`Hide the code (${shortcut("E")})`} aria-label="Hide the code" className={icon}>
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
