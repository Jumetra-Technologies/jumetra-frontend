import { AlertTriangle, X } from "lucide-react";

export type Naming = { mode: "new" } | { mode: "rename"; from: string };

/** Name a new file or rename one, above the code. */
export function FileNameForm({ naming, onSubmit, onCancel }: { naming: Naming; onSubmit: (name: string) => void; onCancel: () => void }) {
  return (
    <form
      className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(String(new FormData(e.currentTarget).get("name") ?? ""));
      }}
    >
      <label className="text-[12.5px] text-muted" htmlFor="sketch-file-name">
        {naming.mode === "new" ? "New file" : `Rename ${naming.from}`}
      </label>
      <input id="sketch-file-name" name="name" autoFocus defaultValue={naming.mode === "rename" ? naming.from : ""} placeholder="motor.h" className="h-8 min-w-0 flex-1 rounded-[8px] border border-border bg-background px-2 font-mono text-[12.5px] outline-none focus-visible:border-primary focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--primary)_22%,transparent)]" onKeyDown={(e) => e.key === "Escape" && onCancel()} data-testid="file-name-input" />
      <button type="submit" className="h-8 rounded-[8px] bg-primary px-3 text-[12.5px] font-medium text-primary-foreground">
        {naming.mode === "new" ? "Create" : "Rename"}
      </button>
      <button type="button" onClick={onCancel} className="h-8 rounded-[8px] px-2 text-[12.5px] text-muted hover:bg-muted-bg">
        Cancel
      </button>
    </form>
  );
}

/** Something went wrong with a file (it couldn't be opened, renamed or closed). */
export function ProblemNote({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <p role="alert" className="flex shrink-0 items-start gap-2 border-b border-border bg-[color-mix(in_srgb,var(--danger)_8%,var(--surface))] px-3 py-2 text-[12.5px] text-danger">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span className="flex-1">{text}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="text-muted">
        <X className="size-3.5" />
      </button>
    </p>
  );
}
