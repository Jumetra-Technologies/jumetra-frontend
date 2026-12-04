/**
 * The code tab's keyboard shortcuts, as VS Code has them. Kept apart from the
 * editor so they can be tested, and so it's one list to read.
 *
 * Shortcuts for the code (save, close a tab, switch tabs, text size) work when
 * the focus is in the code tab. Build and Upload work from anywhere in the
 * project, except while typing in some other text box.
 */

export type EditorKeyAction = "save" | "close-tab" | "next-tab" | "previous-tab" | "zoom-in" | "zoom-out" | "zoom-reset" | "build" | "upload";

export type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/** What a key press asks the code tab to do, if anything. `mac`: ⌘ instead of Ctrl, as everywhere on macOS. */
export function editorKeyAction(e: KeyLike, mac: boolean): EditorKeyAction | null {
  if (e.altKey) return null;
  // Switching tabs is Ctrl+Tab on every system, as in VS Code.
  if (e.ctrlKey && !e.metaKey && e.key === "Tab") return e.shiftKey ? "previous-tab" : "next-tab";
  const command = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!command) return null;
  const key = e.key.toLowerCase();
  // + and = share a key; with Shift it reads "+".
  if (key === "=" || key === "+") return "zoom-in";
  if (key === "-" || key === "_") return "zoom-out";
  if (e.shiftKey) return null;
  if (key === "0") return "zoom-reset";
  if (key === "s") return "save";
  if (key === "w") return "close-tab";
  if (key === "b") return "build";
  if (key === "u") return "upload";
  return null;
}

/** Shortcuts that act on the whole project, not just the code. */
export const PROJECT_WIDE: ReadonlySet<EditorKeyAction> = new Set(["build", "upload"]);

/** Is the focus in a text box that isn't the code (a file name, the board's search, a dialog)? */
export function typingElsewhere(active: Element | null, editorRoot: Element | null): boolean {
  if (!active) return false;
  if (editorRoot?.contains(active)) return false;
  const tag = active.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (active as HTMLInputElement).type;
    return !["button", "checkbox", "radio", "range", "submit", "reset", "color", "file"].includes(type);
  }
  return (active as HTMLElement).isContentEditable === true;
}

/** The tab after (or before) the shown one, round the end. */
export function neighborTab(tabs: readonly string[], active: string | null, step: 1 | -1): string | null {
  if (!tabs.length) return null;
  const at = active ? tabs.indexOf(active) : -1;
  if (at < 0) return tabs[0];
  return tabs[(at + step + tabs.length) % tabs.length];
}

/** Which tab to show when `closing` goes: the one to its right, else the one to its left, as VS Code does. */
export function tabAfterClosing(tabs: readonly string[], closing: string): string | null {
  const at = tabs.indexOf(closing);
  if (at < 0) return tabs[0] ?? null;
  return tabs[at + 1] ?? tabs[at - 1] ?? null;
}
