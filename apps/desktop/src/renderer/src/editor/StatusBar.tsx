import { AlertCircle, AlertTriangle, Check, Loader2 } from "lucide-react";
import type { BuildResult } from "@kiungo/api";
import { cn } from "@kiungo/ui/cn";
import { shortcut } from "../ipc";
import { DEFAULT_CODE_SIZE } from "./code-font";
import type { SaveState } from "./documents";

export interface CaretInfo {
  line: number;
  column: number;
  /** Characters selected, across every selection. */
  selected: number;
}

interface StatusBarProps {
  caret: CaretInfo | null;
  language: string | null;
  save: SaveState | null;
  /** The last build, for its problem count. */
  result: BuildResult | null;
  onProblems: () => void;
  size: number;
  onResetSize: () => void;
}

const LANGUAGE_NAMES: Record<string, string> = { cpp: "C++ (Arduino)", plaintext: "Plain text" };

/** Where the caret is and how the file stands, along the editor's foot, as in VS Code. */
export function StatusBar({ caret, language, save, result, onProblems, size, onResetSize }: StatusBarProps) {
  const problems = result?.diagnostics.length ?? 0;
  const errors = result?.diagnostics.filter((d) => d.severity === "error").length ?? 0;
  const zoom = Math.round((size / DEFAULT_CODE_SIZE) * 100);
  return (
    <div className="flex h-6 shrink-0 items-center gap-0.5 border-t border-border bg-background px-1.5 text-[11.5px] text-muted" role="status" aria-label="Editor status" data-testid="editor-status">
      {result ? (
        <button type="button" onClick={onProblems} className={cn("inline-flex h-5 items-center gap-1 rounded-[5px] px-1.5 hover:bg-muted-bg", errors ? "text-danger" : problems ? "text-warning" : undefined)} title="Show the build's problems" data-testid="editor-problems">
          {problems ? errors ? <AlertCircle className="size-3.5" aria-hidden /> : <AlertTriangle className="size-3.5" aria-hidden /> : <Check className="size-3.5 text-success" aria-hidden />}
          {problems ? `${problems} ${problems === 1 ? "problem" : "problems"}` : "Built, no problems"}
        </button>
      ) : null}
      <span className="flex-1" />
      {caret ? (
        <span className="px-1.5 tabular-nums" data-testid="editor-caret">
          Ln {caret.line}, Col {caret.column}
          {caret.selected ? ` (${caret.selected} selected)` : ""}
        </span>
      ) : null}
      {language ? (
        <>
          <span className="px-1.5">Spaces: 2</span>
          <span className="px-1.5">{LANGUAGE_NAMES[language] ?? language}</span>
        </>
      ) : null}
      {size !== DEFAULT_CODE_SIZE ? (
        <button type="button" onClick={onResetSize} className="h-5 rounded-[5px] px-1.5 tabular-nums hover:bg-muted-bg" title={`Text size. Back to 100% (${shortcut("0")})`} data-testid="editor-zoom">
          {zoom}%
        </button>
      ) : null}
      {save ? (
        <span className={cn("inline-flex items-center gap-1 px-1.5", save.state === "error" && "text-danger")} title={save.message ?? `Kiungo saves as you type (${shortcut("S")} saves now)`} aria-live="polite" data-testid="editor-save">
          {save.state === "saving" ? <Loader2 className="size-3 animate-spin" aria-hidden /> : save.state === "error" ? <AlertTriangle className="size-3" aria-hidden /> : save.state === "saved" ? <Check className="size-3 text-success" aria-hidden /> : null}
          {save.state === "saving" ? "Saving" : save.state === "error" ? (save.message ?? "Not saved") : save.state === "unsaved" ? "Unsaved changes" : "Saved"}
        </span>
      ) : null}
    </div>
  );
}
