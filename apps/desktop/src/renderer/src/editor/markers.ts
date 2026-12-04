import { explain, type Diagnostic } from "@kiungo/core/build";

/** A build problem as an underline in the editor (ERR-01), before it's handed to Monaco. */
export interface ProblemMarker {
  severity: "error" | "warning";
  message: string;
  source?: string;
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

/**
 * Where the underline for a problem at `column` ends: GCC points at where a
 * problem starts, so the underline runs to the end of the word there (or
 * covers the one character, when it points at punctuation or a space).
 */
export function wordEnd(line: string, column: number): number {
  const start = Math.max(1, column);
  const word = /^[A-Za-z0-9_]+/.exec(line.slice(start - 1));
  return start + Math.max(1, word ? word[0].length : 1);
}

/** The build's problems that belong to one file, with their explanations, as underlines. */
export function markersFor(diagnostics: readonly Diagnostic[], file: string, board: string, lineText: (line: number) => string): ProblemMarker[] {
  return diagnostics
    .filter((d) => d.file === file && d.line > 0)
    .map((d) => {
      const why = explain(d, board);
      const startColumn = Math.max(1, d.column);
      return {
        severity: d.severity === "error" ? "error" : "warning",
        message: why ? `${why.title}\n${why.text}` : d.message,
        source: why ? `The compiler said: ${d.message}` : undefined,
        startLineNumber: d.line,
        startColumn,
        endLineNumber: d.line,
        endColumn: wordEnd(lineText(d.line), startColumn),
      };
    });
}
