import { useEffect, useState, type RefObject } from "react";
import { CODE_FONT_FAMILY, lineHeightFor, loadCodeFont, watchCodeFont } from "./code-font";
import { monaco } from "./monaco";
import { attachSmartEditing, registerArduinoLanguage, TYPING_OPTIONS } from "./smart-editing";
import type { CaretInfo } from "./StatusBar";

const isDark = () => document.documentElement.dataset.theme === "dark";
const themeName = () => (isDark() ? "kiungo-dark" : "kiungo-light");

/** The editor's look and behavior, at a text size. */
export function editorOptions(size: number): monaco.editor.IStandaloneEditorConstructionOptions {
  return {
    ...TYPING_OPTIONS,
    fontFamily: CODE_FONT_FAMILY,
    fontSize: size,
    lineHeight: lineHeightFor(size),
    // Place the caret, selections and highlights from the text as drawn, never from cached
    // character widths: they can't drift onto the letters, whatever the font or display scale.
    disableMonospaceOptimizations: true,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    tabSize: 2,
    insertSpaces: true,
    detectIndentation: false,
    padding: { top: 10 },
    smoothScrolling: true,
    fixedOverflowWidgets: true,
    automaticLayout: true,
  };
}

/**
 * The Monaco editor in `host`, made once the code font has loaded (so the
 * caret is placed against the font that's drawn), following the app's light
 * or dark mode. Null until it's ready. Files are shown in it by the caller.
 */
export function useCodeEditor(host: RefObject<HTMLDivElement | null>, size: number): monaco.editor.IStandaloneCodeEditor | null {
  const [editor, setEditor] = useState<monaco.editor.IStandaloneCodeEditor | null>(null);
  // The size the editor is made with; later changes go through updateOptions below.
  const [initialSize] = useState(size);

  useEffect(() => {
    let gone = false;
    let made: monaco.editor.IStandaloneCodeEditor | null = null;
    const cleanups: (() => void)[] = [];
    void loadCodeFont().then(() => {
      if (gone || !host.current) return;
      registerArduinoLanguage();
      made = monaco.editor.create(host.current, { ...editorOptions(initialSize), model: null, theme: themeName() });
      const smart = attachSmartEditing(made);
      cleanups.push(() => smart.dispose());
      // Another part of the code font loaded later (another alphabet): measure again.
      cleanups.push(watchCodeFont(() => monaco.editor.remeasureFonts()));
      // The editor follows the app's light or dark mode.
      const observer = new MutationObserver(() => monaco.editor.setTheme(themeName()));
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      cleanups.push(() => observer.disconnect());
      setEditor(made);
    });
    return () => {
      gone = true;
      for (const cleanup of cleanups) cleanup();
      made?.dispose();
      setEditor(null);
    };
  }, [host, initialSize]);

  useEffect(() => {
    editor?.updateOptions({ fontSize: size, lineHeight: lineHeightFor(size) });
  }, [editor, size]);

  return editor;
}

/** Ln, Col and the selection, for the status bar; leaving the code calls `onLeave` (it saves). */
export function useCaret(editor: monaco.editor.IStandaloneCodeEditor | null, onLeave: () => void): CaretInfo | null {
  const [caret, setCaret] = useState<CaretInfo | null>(null);
  useEffect(() => {
    if (!editor) return;
    const update = () => {
      const model = editor.getModel();
      const position = editor.getPosition();
      if (!model || !position) return setCaret(null);
      const selected = (editor.getSelections() ?? []).reduce((n, s) => n + model.getValueLengthInRange(s), 0);
      setCaret({ line: position.lineNumber, column: position.column, selected });
    };
    const subs = [editor.onDidChangeCursorSelection(update), editor.onDidChangeModel(update), editor.onDidBlurEditorText(onLeave)];
    update();
    return () => subs.forEach((s) => s.dispose());
  }, [editor, onLeave]);
  return caret;
}
