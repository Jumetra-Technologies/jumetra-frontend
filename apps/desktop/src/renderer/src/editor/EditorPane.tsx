import { useCallback, useEffect, useRef, useState } from "react";
import type { EditorBridge } from "../project/program";
import { BoardHelp } from "../hardware/BoardHelp";
import { UploadPicker, type UploadTarget } from "../hardware/UploadPicker";
import { BuildPanel } from "./BuildPanel";
import { readCodeSize, stepCodeSize, writeCodeSize } from "./code-font";
import { ConfirmTrash } from "./ConfirmTrash";
import { EditorToolbar } from "./EditorToolbar";
import { FileNameForm, ProblemNote, type Naming } from "./FileNameForm";
import { neighborTab, type EditorKeyAction } from "./keys";
import { monaco } from "./monaco";
import { StatusBar } from "./StatusBar";
import { TabStrip } from "./TabStrip";
import { useBuildUpload } from "./useBuildUpload";
import { useCaret, useCodeEditor } from "./useCodeEditor";
import { useDocuments } from "./useDocuments";
import { useEditorKeys } from "./useEditorKeys";
import { useSketchTabs } from "./useSketchTabs";

interface EditorPaneProps {
  projectPath: string;
  /** The board's name, for explanations: "the Arduino Uno". */
  board: string;
  /** The lab part the project is written for ("arduino-uno"): which boards it can upload to. */
  boardPart: string;
  /** Lets the lab's Run save the files and show its build's problems here. */
  bridge?: { current: EditorBridge | null };
  running: boolean;
  onRun: () => void;
  onStop: () => void;
  onClose: () => void;
}

/** Code beside the circuit (DSK-30, EDT-01 to EDT-06): the sketch's files in tabs, saved as you type. */
export function EditorPane({ projectPath, board, boardPart, bridge, running, onRun, onStop, onClose }: EditorPaneProps) {
  const root = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(readCodeSize);
  const editor = useCodeEditor(host, size);
  const [naming, setNaming] = useState<Naming | null>(null);
  /** The file waiting for "Move to trash" in the app's dialog (never a native confirm: it would block the Esc emergency stop). */
  const [trashing, setTrashing] = useState<string | null>(null);
  const markChangedRef = useRef<(name: string) => void>(() => undefined);
  const store = useDocuments(
    projectPath,
    useCallback((name: string) => markChangedRef.current(name), []),
  );
  const { list, tabs, active, setActive, problem, setProblem, open, showProblems, reveal, applyFix, closeTab, closeOthers, create, rename, remove } = useSketchTabs({ projectPath, board, store, editor });

  const submitName = async (value: string) => {
    if (!naming) return;
    const name = value.trim();
    const done = naming.mode === "new" ? await create(name) : await rename(naming.from, name);
    if (done) setNaming(null);
  };

  const flush = useCallback(() => store?.flushAll() ?? Promise.resolve(), [store]);
  const { build, panel, setPanel, runBuild, showBuild, markChanged, upload, runUpload, showUpload, boards, targets, target, chooseTarget, plugged, uploadBusy, working, stopAll, helpOpen, setHelpOpen } = useBuildUpload({ projectPath, boardPart, flush, showProblems, running, onStop });
  useEffect(() => {
    markChangedRef.current = markChanged;
  }, [markChanged]);

  // The lab's Run saves here, shows its build's problems here, and uses the board picked here.
  const targetRef = useRef<UploadTarget | null>(null);
  useEffect(() => {
    targetRef.current = plugged ? target : null;
  }, [plugged, target]);
  const bridgeRef = bridge;
  useEffect(() => {
    if (!bridgeRef) return;
    bridgeRef.current = { flush, showBuild: (result) => void showBuild(result, false), target: () => targetRef.current, showUpload: (result, chosen) => void showUpload(result, chosen) };
    return () => {
      bridgeRef.current = null;
    };
  }, [bridgeRef, flush, showBuild, showUpload]);

  // Ln, Col and the selection, for the status bar; leaving the code saves it.
  const caret = useCaret(editor, useCallback(() => void store?.flushAll(), [store]));

  // Ctrl+Enter (⌘↵) runs from the code, as it does from the lab; the command is made once and reads Run or Stop now.
  const runRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    runRef.current = running ? onStop : onRun;
  }, [running, onRun, onStop]);
  useEffect(() => {
    editor?.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current());
  }, [editor]);

  const find = () => {
    editor?.focus();
    void editor?.getAction("actions.find")?.run();
  };

  const zoom = useCallback((step: "in" | "out" | "reset") => {
    setSize((s) => {
      const next = stepCodeSize(s, step);
      writeCodeSize(next);
      return next;
    });
  }, []);

  // ----- keys ---------------------------------------------------------------------------
  const act = useRef<(action: EditorKeyAction) => void>(() => undefined);
  const perform = (action: EditorKeyAction) => {
    if (action === "save") return void (active && store?.save(active));
    if (action === "close-tab") return active ? closeTab(active) : undefined;
    if (action === "next-tab" || action === "previous-tab") {
      const next = neighborTab(tabs, active, action === "next-tab" ? 1 : -1);
      return next ? setActive(next) : undefined;
    }
    if (action === "zoom-in" || action === "zoom-out" || action === "zoom-reset") return zoom(action === "zoom-in" ? "in" : action === "zoom-out" ? "out" : "reset");
    if (action === "build") return void runBuild();
    if (action === "upload") return plugged ? void runUpload() : setHelpOpen(true);
  };
  useEffect(() => {
    act.current = perform;
  });
  useEditorKeys(root, host, act);

  const shownDoc = active ? store?.get(active) : undefined;

  return (
    <section ref={root} className="@container flex h-full min-h-0 min-w-0 flex-col border-l border-border bg-surface" aria-label="Code" data-testid="editor-pane" data-own-keys>
      <EditorToolbar
        building={build.status === "building"}
        running={running}
        uploading={uploadBusy}
        plugged={plugged}
        port={target?.port ?? null}
        canStop={running || working}
        stopTitle={uploadBusy ? "Stop the upload" : build.status === "building" ? "Stop the build" : "Stop"}
        onBuild={() => void runBuild()}
        onRun={onRun}
        onUpload={() => (plugged ? void runUpload() : setHelpOpen(true))}
        onStop={stopAll}
        onFind={find}
        onHide={onClose}
        picker={<UploadPicker boards={boards} targets={targets} value={target} onChange={chooseTarget} onHelp={() => setHelpOpen(true)} busy={uploadBusy} />}
      />

      <TabStrip
        tabs={tabs}
        active={active}
        files={list}
        stateOf={(name) => store?.stateOf(name) ?? { state: "saved" }}
        onSelect={setActive}
        onClose={closeTab}
        onCloseOthers={closeOthers}
        onRename={(name) => setNaming({ mode: "rename", from: name })}
        onTrash={setTrashing}
        onOpen={(name) => void open(name)}
        onNew={() => setNaming({ mode: "new" })}
      />

      {naming ? <FileNameForm naming={naming} onSubmit={(name) => void submitName(name)} onCancel={() => setNaming(null)} /> : null}
      {problem ? <ProblemNote text={problem} onDismiss={() => setProblem(null)} /> : null}

      <div ref={host} className="min-h-0 flex-1" data-native-scrollbar data-testid="code-editor" />

      {panel.open ? (
        <div className="h-[clamp(160px,40%,340px)] shrink-0">
          <BuildPanel
            projectPath={projectPath}
            board={board}
            state={build}
            tab={panel.tab}
            onTab={(tab) => setPanel({ open: true, tab })}
            onClose={() => setPanel((p) => ({ ...p, open: false }))}
            onReveal={(d) => void reveal(d)}
            sourceOf={(name) => {
              const doc = store?.get(name);
              return doc && !doc.model.isDisposed() ? doc.model.getValue() : null;
            }}
            onApplyFix={(fix) => void applyFix(fix)}
            onLibrariesChanged={() => void runBuild()}
            upload={upload}
            onRetryUpload={(as) => void runUpload(as)}
            onStop={stopAll}
            serialPort={target && plugged ? target.port : null}
            boards={boards?.boards ?? []}
          />
        </div>
      ) : null}

      <StatusBar
        caret={shownDoc ? caret : null}
        language={shownDoc ? shownDoc.model.getLanguageId() : null}
        save={shownDoc ? shownDoc.state : null}
        result={build.result}
        onProblems={() => setPanel({ open: true, tab: "problems" })}
        size={size}
        onResetSize={() => zoom("reset")}
      />
      <BoardHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
      <ConfirmTrash name={trashing} onConfirm={(name) => {
          setTrashing(null);
          void remove(name);
        }} onCancel={() => setTrashing(null)} />
    </section>
  );
}
