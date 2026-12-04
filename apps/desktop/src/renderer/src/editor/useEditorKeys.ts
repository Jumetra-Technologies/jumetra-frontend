import { useEffect, type RefObject } from "react";
import { isMac } from "../ipc";
import { editorKeyAction, PROJECT_WIDE, typingElsewhere, type EditorKeyAction } from "./keys";

/**
 * The editor's shortcuts (EDT-07): Ctrl+S, Ctrl+W, Ctrl+Tab, zoom, build and
 * upload. Code-only keys need focus in the pane; build and upload work from
 * anywhere in the project, but never while typing in another box.
 */
export function useEditorKeys(root: RefObject<HTMLElement | null>, host: RefObject<HTMLElement | null>, act: RefObject<(action: EditorKeyAction) => void>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = editorKeyAction(e, isMac);
      if (!action) return;
      const focus = document.activeElement;
      const inPane = Boolean(root.current?.contains(focus));
      if (!PROJECT_WIDE.has(action) && !inPane) return;
      // Ctrl+W never closes the window from here (the app menu owns it otherwise), even in the file-name box.
      if (action === "close-tab" && inPane) e.preventDefault();
      if (typingElsewhere(focus, host.current)) return;
      e.preventDefault();
      e.stopPropagation();
      act.current(action);
    };
    // Capture: before the editor sees the key, so it can't type or swallow it.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [root, host, act]);
}
