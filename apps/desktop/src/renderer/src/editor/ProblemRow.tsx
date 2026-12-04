import { useState } from "react";
import { AlertCircle, AlertTriangle, ChevronDown, ChevronRight, Loader2, Plus, Wand2 } from "lucide-react";
import { applyEdits, explain, libraryForHeader, quickFix, type Diagnostic, type QuickFix } from "@kiungo/core/build";
import { cn } from "@kiungo/ui/cn";

/** The lines a fix changes, with a line of context each side, for the preview (FIX-01). */
export function fixPreview(source: string, fix: QuickFix): Array<{ kind: " " | "-" | "+"; line: number; text: string }> {
  const before = source.split("\n");
  const after = applyEdits(source, fix.edits).split("\n");
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  const from = Math.max(0, start - 1);
  const rows: Array<{ kind: " " | "-" | "+"; line: number; text: string }> = [];
  for (let i = from; i < start; i++) rows.push({ kind: " ", line: i + 1, text: before[i] });
  for (let i = start; i < before.length - end; i++) rows.push({ kind: "-", line: i + 1, text: before[i] });
  for (let i = start; i < after.length - end; i++) rows.push({ kind: "+", line: i + 1, text: after[i] });
  if (end > 0) rows.push({ kind: " ", line: after.length - end + 1, text: after[after.length - end] });
  return rows;
}

export function ProblemRow({
  d,
  board,
  stale,
  sourceOf,
  onReveal,
  onApplyFix,
  onAddLibrary,
  adding,
  all,
}: {
  d: Diagnostic;
  board: string;
  stale: boolean;
  sourceOf: (file: string) => string | null;
  onReveal: (d: Diagnostic) => void;
  onApplyFix: (fix: QuickFix) => void;
  onAddLibrary: (name: string) => void;
  adding: string | null;
  all: Diagnostic[];
}) {
  const [open, setOpen] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const why = explain(d, board);
  const source = d.file ? sourceOf(d.file) : null;
  const fix = !stale && source !== null ? quickFix(d, source, all) : null;
  const library = why?.header ? libraryForHeader(why.header) : null;
  const where = d.file ? `${d.file}:${d.line}` : "When linking";
  const Icon = d.severity === "error" ? AlertCircle : AlertTriangle;

  return (
    <li className="border-b border-border last:border-b-0" data-testid="problem">
      <div className="flex items-start gap-2 px-3 py-2">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? "Hide details" : "Show details"} className="mt-0.5 text-muted hover:text-foreground">
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </button>
        <Icon className={cn("mt-0.5 size-3.5 shrink-0", d.severity === "error" ? "text-danger" : "text-warning")} aria-label={d.severity} />
        <button type="button" onClick={() => onReveal(d)} disabled={!d.file} className="min-w-0 flex-1 text-left disabled:cursor-default">
          <span className="block text-[12.5px] text-foreground">{why?.title ?? d.message}</span>
          <span className="block font-mono text-[11px] text-muted">
            {where}
            {stale ? " · changed since the build" : ""}
          </span>
        </button>
        {library ? (
          <button
            type="button"
            onClick={() => onAddLibrary(library.name)}
            disabled={adding !== null}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[7px] bg-primary px-2 text-[12px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            data-testid="problem-add-library"
          >
            {adding === library.name ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
            Add {library.name}
          </button>
        ) : fix ? (
          <button
            type="button"
            onClick={() => setPreviewing((p) => !p)}
            aria-expanded={previewing}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[7px] border border-border px-2 text-[12px] font-medium text-foreground hover:bg-muted-bg"
            data-testid="problem-fix"
          >
            <Wand2 className="size-3.5" aria-hidden />
            Fix
          </button>
        ) : null}
      </div>
      {previewing && fix && source !== null ? (
        <div className="mx-3 mb-2 overflow-hidden rounded-[8px] border border-border" data-testid="fix-preview">
          <p className="border-b border-border bg-muted-bg px-2 py-1 text-[12px] text-foreground">{fix.title}</p>
          <div className="overflow-x-auto font-mono text-[11.5px] leading-[18px]" data-native-scrollbar>
            {fixPreview(source, fix).map((row, i) => (
              <div key={i} className={cn("whitespace-pre px-2", row.kind === "-" ? "bg-[color-mix(in_srgb,var(--danger)_10%,transparent)]" : row.kind === "+" ? "bg-[color-mix(in_srgb,var(--success)_12%,transparent)]" : "text-muted")}>
                <span className="select-none text-muted">{`${String(row.line).padStart(4)} ${row.kind === " " ? " " : row.kind === "-" ? "−" : "+"} `}</span>
                {row.text}
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-1.5 border-t border-border px-2 py-1.5">
            <button type="button" onClick={() => setPreviewing(false)} className="h-7 rounded-[7px] px-2 text-[12px] text-muted hover:bg-muted-bg">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyFix(fix);
                setPreviewing(false);
              }}
              className="h-7 rounded-[7px] bg-primary px-2.5 text-[12px] font-medium text-primary-foreground hover:opacity-90"
              data-testid="fix-apply"
            >
              Make this change
            </button>
          </div>
        </div>
      ) : null}
      {open ? (
        <div className="px-3 pb-2 pl-[52px] text-[12.5px] leading-[1.5] text-muted">
          {why ? <p className="text-foreground">{why.text}</p> : null}
          {library ? <p className="mt-1">{library.does}. Adding it pins the newest version in this sketch; the first build after needs the internet.</p> : null}
          <p className="mt-1 font-mono text-[11.5px]">
            The compiler said: {d.message}
            {d.notes.map((n, i) => (
              <span key={i} className="block">
                {n.file ? `${n.file}:${n.line}: ` : ""}
                {n.message}
              </span>
            ))}
          </p>
        </div>
      ) : null}
    </li>
  );
}
