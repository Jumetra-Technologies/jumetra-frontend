import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BuildResult, UploadResult } from "@kiungo/api";
import type { Diagnostic } from "@kiungo/core/build";
import { uploadTargetsFor, type HardwareBoardId } from "@kiungo/core/hardware/boards";
import { invoke } from "../ipc";
import { resolveTarget, type UploadTarget } from "../hardware/UploadPicker";
import { useBoards } from "../hardware/useBoards";
import type { BuildState, BuildTab, UploadState } from "./BuildPanel";

/** After this long a build says the first one downloads the board package and libraries. */
const SLOW_BUILD_MS = 4000;

/** The board last uploaded to, per project, so it's chosen again next time. */
const targetKey = (projectPath: string) => `kiungo.desktop.upload:${projectPath}`;
function savedTarget(projectPath: string): UploadTarget | null {
  try {
    const raw = JSON.parse(localStorage.getItem(targetKey(projectPath)) ?? "null") as UploadTarget | null;
    return raw && typeof raw.port === "string" && typeof raw.board === "string" ? raw : null;
  } catch {
    return null;
  }
}

interface Options {
  projectPath: string;
  /** The lab part the project is written for ("arduino-uno"): which boards it can upload to. */
  boardPart: string;
  /** Save every file and wait: a build compiles what's on disk. */
  flush: () => Promise<void>;
  /** Put a build's problems on their lines (opening the files they're in). */
  showProblems: (diagnostics: readonly Diagnostic[]) => Promise<void>;
  /** The lab is running (Stop stops it too). */
  running: boolean;
  onStop: () => void;
}

/** Build (BLD-01, ERR-01) and upload to a real board (BLD-06): their state, and the board to upload to. */
export function useBuildUpload({ projectPath, boardPart, flush, showProblems, running, onStop }: Options) {
  const [build, setBuild] = useState<BuildState>({ status: "idle", slow: false, result: null, changed: new Set() });
  const [panel, setPanel] = useState<{ open: boolean; tab: BuildTab }>({ open: false, tab: "problems" });
  const boards = useBoards();
  const targets = useMemo(() => uploadTargetsFor(boardPart), [boardPart]);
  const [target, setTarget] = useState<UploadTarget | null>(() => savedTarget(projectPath));
  const [upload, setUpload] = useState<UploadState>({ status: "idle", result: null, target: null });
  const [helpOpen, setHelpOpen] = useState(false);

  const chooseTarget = useCallback(
    (next: UploadTarget) => {
      setTarget(next);
      try {
        localStorage.setItem(targetKey(projectPath), JSON.stringify(next));
      } catch {
        // Remembering the board is a convenience.
      }
    },
    [projectPath],
  );

  // As boards come and go: keep the chosen board (and find it on a new port), or suggest one
  // USB says is this project's board. An unknown port is never chosen for you (HW-01).
  const uploadBusy = upload.status === "building" || upload.status === "uploading";
  useEffect(() => {
    if (!boards || uploadBusy) return;
    const next = resolveTarget(target, boards.boards, targets);
    if (next === target || !next) return;
    // Boards come and go over USB: following them is syncing with the outside world.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (target) chooseTarget(next);
    else setTarget(next);
  }, [boards, target, targets, uploadBusy, chooseTarget]);

  /** A file was edited: its problems may have moved, so it offers no fixes until the next build. */
  const markChanged = useCallback((name: string) => {
    setBuild((b) => (b.changed.has(name) || !b.result?.diagnostics.some((d) => d.file === name) ? b : { ...b, changed: new Set(b.changed).add(name) }));
  }, []);

  /** Show a build's problems: in the panel and on their lines. A Run's build opens the panel only if it failed. */
  const showBuild = useCallback(
    async (result: BuildResult, fromBuildButton: boolean) => {
      await showProblems(result.diagnostics);
      setBuild({ status: "done", slow: false, result, changed: new Set() });
      if (fromBuildButton || !result.ok) setPanel((p) => ({ open: true, tab: result.ok && p.open ? p.tab : "problems" }));
    },
    [showProblems],
  );

  const building = useRef(false);
  const runBuild = useCallback(async () => {
    if (building.current) return;
    building.current = true;
    setBuild((b) => ({ ...b, status: "building", slow: false }));
    const slow = window.setTimeout(() => setBuild((b) => (b.status === "building" ? { ...b, slow: true } : b)), SLOW_BUILD_MS);
    try {
      await flush();
      const result = await invoke("build:compile", projectPath).catch(() => ({ ok: false, diagnostics: [], durationMs: 0, log: "", message: "The build didn't run. Try again." }));
      await showBuild(result, true);
    } finally {
      window.clearTimeout(slow);
      building.current = false;
    }
  }, [flush, projectPath, showBuild]);

  /** An upload's outcome, or a Hybrid run's: a failed build shows its problems like any build. */
  const showUpload = useCallback(
    async (result: UploadResult, chosen: UploadTarget) => {
      await showProblems(result.build.diagnostics);
      setBuild({ status: "done", slow: false, result: result.build, changed: new Set() });
      setUpload({ status: "done", result, target: chosen });
      if (!result.ok) setPanel({ open: true, tab: "problems" });
    },
    [showProblems],
  );

  const plugged = Boolean(target && boards?.boards.some((b) => b.port === target.port));
  const runUpload = useCallback(
    async (as?: HardwareBoardId) => {
      if (!target || uploadBusy) return;
      const chosen: UploadTarget = { ...target, board: as ?? target.board };
      if (as) chooseTarget(chosen);
      if (!boards?.boards.some((b) => b.port === chosen.port)) {
        setHelpOpen(true);
        return;
      }
      setUpload({ status: "building", result: null, target: chosen, startedAt: Date.now() });
      setPanel({ open: true, tab: "problems" });
      const stop = window.kiungo.on("upload:stage", ({ projectPath: p, stage }) => {
        if (p === projectPath && stage === "uploading") setUpload((u) => ({ ...u, status: "uploading" }));
      });
      try {
        await flush();
        const result: UploadResult = await invoke("upload:start", projectPath, chosen.port, chosen.board).catch(() => ({
          ok: false,
          stage: "upload" as const,
          build: { ok: false, diagnostics: [], durationMs: 0, log: "" },
          problem: { id: "unknown" as const, title: "The upload didn't run. Try again.", steps: [] },
          log: "",
          durationMs: 0,
        }));
        await showUpload(result, chosen);
      } finally {
        stop();
      }
    },
    [target, uploadBusy, boards, chooseTarget, flush, projectPath, showUpload],
  );

  /** Stop: the lab's run, and any build or upload, ending the program that holds the board's port. */
  const working = uploadBusy || build.status === "building";
  const stopAll = useCallback(() => {
    if (working) void invoke("build:stop", projectPath).catch(() => false);
    if (running) onStop();
  }, [working, running, onStop, projectPath]);

  return { build, panel, setPanel, runBuild, showBuild, markChanged, upload, runUpload, showUpload, boards, targets, target, chooseTarget, plugged, uploadBusy, working, stopAll, helpOpen, setHelpOpen };
}
