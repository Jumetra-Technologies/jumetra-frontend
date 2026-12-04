import { useCallback, useEffect, useRef, useState } from "react";
import type { SketchFile } from "@kiungo/api";
import type { Diagnostic, QuickFix } from "@kiungo/core/build";
import { invoke } from "../ipc";
import type { Doc, DocumentStore } from "./documents";
import { tabAfterClosing } from "./keys";
import { markersFor } from "./markers";
import { languageFor, monaco } from "./monaco";
import type { Model } from "./useDocuments";

const MARKERS = "kiungo-build";

interface Options {
  projectPath: string;
  /** The board's name, for explanations: "the Arduino Uno". */
  board: string;
  store: DocumentStore<Model> | null;
  editor: monaco.editor.IStandaloneCodeEditor | null;
}

/**
 * The sketch's files as tabs (EDT-02, EDT-03): which are open, which is shown,
 * making, renaming and deleting them, and going to a build problem's line.
 * Saving is the document store's; this decides what's on screen.
 */
export function useSketchTabs({ projectPath, board, store, editor }: Options) {
  const [list, setList] = useState<SketchFile[]>([]);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** The last build's problems, for files opened after it. */
  const diagnostics = useRef<readonly Diagnostic[]>([]);

  const applyMarkers = useCallback(
    (doc: Doc<Model>) => {
      if (doc.model.isDisposed()) return;
      const lines = doc.model.getLineCount();
      const marks = markersFor(diagnostics.current, doc.name, board, (n) => (n <= lines ? doc.model.getLineContent(n) : ""));
      monaco.editor.setModelMarkers(doc.model, MARKERS, marks.map((m) => ({ ...m, severity: m.severity === "error" ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning })));
    },
    [board],
  );

  /** Load a file without showing it; its error message if it can't be read. */
  const load = useCallback(
    async (name: string): Promise<Doc<Model> | string> => {
      if (!store) return "The editor isn't ready yet.";
      const doc = await store.open(name);
      if (typeof doc !== "string") applyMarkers(doc);
      return doc;
    },
    [store, applyMarkers],
  );

  const open = useCallback(
    async (name: string) => {
      setProblem(null);
      const doc = await load(name);
      if (typeof doc === "string") return setProblem(doc);
      setTabs((t) => (t.includes(name) ? t : [...t, name]));
      setActive(name);
    },
    [load],
  );

  const reloadList = useCallback(async () => {
    const next = await invoke("sketch:list", projectPath);
    setList(next);
    return next;
  }, [projectPath]);

  // The main sketch file opens first (on the next tick, so the first render isn't redone).
  useEffect(() => {
    if (!store) return;
    const id = window.setTimeout(() => {
      void reloadList().then((names) => {
        // Another project's files: start again from its main file.
        setTabs([]);
        setActive(null);
        const main = names.find((f) => f.main) ?? names[0];
        if (main) void open(main.name);
      });
    }, 0);
    return () => window.clearTimeout(id);
  }, [store, reloadList, open]);

  /** A build's problems: on their lines, in every file they're in (opened, so fixes can be offered). */
  const showProblems = useCallback(
    async (found: readonly Diagnostic[]) => {
      diagnostics.current = found;
      for (const name of new Set(found.map((d) => d.file).filter((f): f is string => Boolean(f)))) await load(name);
      for (const doc of store?.all() ?? []) applyMarkers(doc);
    },
    [load, store, applyMarkers],
  );

  // The shown file, keeping each file's cursor and scroll; the one left is saved.
  useEffect(() => {
    if (!editor || !store) return;
    const leaving = store.byModel(editor.getModel());
    const doc = active ? store.get(active) : undefined;
    if (leaving === doc) return;
    if (leaving) {
      leaving.view = editor.saveViewState();
      void store.save(leaving.name);
    }
    editor.setModel(doc?.model ?? null);
    if (doc?.view) editor.restoreViewState(doc.view as monaco.editor.ICodeEditorViewState);
    if (doc) editor.focus();
  }, [editor, store, active]);

  /** Show a problem's line, once its file is the one shown. */
  const reveal = useCallback(
    async (d: Pick<Diagnostic, "file" | "line" | "column">) => {
      if (!d.file || !store || !editor) return;
      await open(d.file);
      const doc = store.get(d.file);
      if (!doc) return;
      // The effect above shows it on the next render; showing it now makes the position stick.
      if (editor.getModel() !== doc.model) {
        const leaving = store.byModel(editor.getModel());
        if (leaving) leaving.view = editor.saveViewState();
        editor.setModel(doc.model);
      }
      const position = { lineNumber: d.line, column: Math.max(1, d.column) };
      editor.setPosition(position);
      editor.revealPositionInCenter(position);
      editor.focus();
    },
    [open, store, editor],
  );

  /** Make a fix as one undo step (FIX-01). */
  const applyFix = useCallback(
    async (fix: QuickFix) => {
      const doc = await load(fix.file);
      if (typeof doc === "string") return setProblem(doc);
      doc.model.pushStackElement();
      doc.model.pushEditOperations([], fix.edits.map((e) => ({ range: new monaco.Range(e.line, e.column, e.line, e.column + e.length), text: e.text })), () => null);
      doc.model.pushStackElement();
      const first = fix.edits[0];
      await reveal({ file: fix.file, line: first.line, column: first.column + first.text.length });
    },
    [load, reveal],
  );

  /** Close a tab; the neighbor to its right is shown, as in VS Code. The last tab stays. */
  const closeTab = useCallback(
    (name: string) => {
      if (tabs.length < 2 || !tabs.includes(name)) return;
      if (active === name) setActive(tabAfterClosing(tabs, name));
      setTabs(tabs.filter((t) => t !== name));
      // Its model goes only once its last save is on disk; if that save fails, the tab comes back.
      void store?.close(name).then((closed) => {
        if (closed || store.get(name)?.state.state !== "error") return;
        setTabs((t) => (t.includes(name) ? t : [...t, name]));
        setProblem((p) => p ?? `${name} couldn't be saved, so it stays open.`);
      });
    },
    [tabs, active, store],
  );

  const closeOthers = (name: string) => {
    for (const other of tabs) if (other !== name) closeTab(other);
    setTabs([name]);
    setActive(name);
  };

  /** Make a new file and show it. False if it couldn't be made (the reason is shown). */
  const create = async (name: string): Promise<boolean> => {
    const result = await invoke("sketch:create", projectPath, name);
    if (!result.ok) return (setProblem(result.message), false);
    await reloadList();
    await open(name);
    return true;
  };

  /** Rename a file: same text, same undo history; only the name (and how it's highlighted) changes. */
  const rename = async (from: string, name: string): Promise<boolean> => {
    if (!store) return false;
    await store.settle(from);
    const result = await invoke("sketch:rename", projectPath, from, name);
    if (!result.ok) return (setProblem(result.message), false);
    store.renamed(from, name);
    const doc = store.get(name);
    if (doc) monaco.editor.setModelLanguage(doc.model, languageFor(name));
    setTabs((t) => t.map((x) => (x === from ? name : x)));
    setActive((a) => (a === from ? name : a));
    setProblem(null);
    await reloadList();
    return true;
  };

  /** Move a file to the trash. Its tab closes, and the neighboring one (or the main file) is shown. */
  const remove = async (name: string) => {
    if (!store) return;
    await store.settle(name);
    const result = await invoke("sketch:delete", projectPath, name);
    if (!result.ok) return setProblem(result.message);
    store.discard(name);
    const next = tabs.filter((t) => t !== name);
    const main = list.find((f) => f.main)?.name;
    if (active === name) {
      const shown = tabAfterClosing(tabs, name) ?? main ?? null;
      if (shown && !next.includes(shown)) next.push(shown);
      setActive(shown);
      if (shown) void open(shown);
    }
    setTabs(next);
    await reloadList();
  };

  return { list, tabs, active, setActive, problem, setProblem, open, showProblems, reveal, applyFix, closeTab, closeOthers, create, rename, remove };
}
