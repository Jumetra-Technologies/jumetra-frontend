import { afterEach, describe, expect, it, vi } from "vitest";
import { CODE_FONT, CODE_SIZES, DEFAULT_CODE_SIZE, lineHeightFor, loadCodeFont, readCodeSize, stepCodeSize, watchCodeFont, writeCodeSize } from "../src/renderer/src/editor/code-font";
import { DocumentStore, type ReadResult, type TextModel, type WriteResult } from "../src/renderer/src/editor/documents";
import { editorKeyAction, neighborTab, PROJECT_WIDE, tabAfterClosing, typingElsewhere, type KeyLike } from "../src/renderer/src/editor/keys";
import { markersFor, wordEnd } from "../src/renderer/src/editor/markers";

// ----- a stand-in for Monaco's text model ------------------------------------------------

class FakeModel implements TextModel {
  private disposed = false;
  private readonly listeners = new Set<() => void>();
  constructor(private value: string) {}
  getValue() {
    return this.value;
  }
  /** The user types: the whole text becomes `next`. */
  type(next: string) {
    this.value = next;
    for (const listener of this.listeners) listener();
  }
  isDisposed() {
    return this.disposed;
  }
  dispose() {
    this.disposed = true;
  }
  onDidChangeContent(listener: () => void) {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }
}

/** A promise you settle by hand, for a write that takes its time. */
function later<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** A disk whose writes finish when the test says so (or at once, with `instant`). */
function disk(files: Record<string, string>, instant = true) {
  const writes: Array<{ name: string; text: string; done: (r: WriteResult) => void }> = [];
  let running = 0;
  let mostAtOnce = 0;
  const read = vi.fn(async (name: string): Promise<ReadResult> => (name in files ? { ok: true, content: files[name] } : { ok: false, message: `No ${name}.` }));
  const write = vi.fn((name: string, text: string): Promise<WriteResult> => {
    running++;
    mostAtOnce = Math.max(mostAtOnce, running);
    const settle = later<WriteResult>();
    writes.push({ name, text, done: settle.resolve });
    if (instant) settle.resolve({ ok: true });
    return settle.promise.then((r) => {
      running--;
      if (r.ok) files[name] = text;
      return r;
    });
  });
  return { files, read, write, writes, mostAtOnce: () => mostAtOnce };
}

const flushPromises = () => new Promise((r) => setTimeout(r, 0));

function storeOn(d: ReturnType<typeof disk>, delayMs = 20) {
  return new DocumentStore<FakeModel>({ read: d.read, write: d.write, createModel: (text) => new FakeModel(text), delayMs });
}

afterEach(() => vi.useRealTimers());

describe("saving as you type (EDT-01, EDT-04)", () => {
  it("saves a short while after the last keystroke, and shows Unsaved then Saved", async () => {
    vi.useFakeTimers();
    const d = disk({ "sketch.ino": "a" });
    const store = storeOn(d, 400);
    const doc = await store.open("sketch.ino");
    if (typeof doc === "string") throw new Error(doc);
    doc.model.type("ab");
    doc.model.type("abc");
    expect(store.stateOf("sketch.ino").state).toBe("unsaved");
    await vi.advanceTimersByTimeAsync(399);
    expect(d.write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(d.write).toHaveBeenCalledTimes(1);
    expect(d.files["sketch.ino"]).toBe("abc");
    expect(store.stateOf("sketch.ino").state).toBe("saved");
  });

  it("runs one file's saves one after the other, and the last one writes the newest text", async () => {
    const d = disk({ "sketch.ino": "" }, false);
    const store = storeOn(d);
    const doc = await store.open("sketch.ino");
    if (typeof doc === "string") throw new Error(doc);
    doc.model.type("first");
    const one = store.save("sketch.ino");
    await flushPromises();
    doc.model.type("second");
    const two = store.save("sketch.ino");
    doc.model.type("third");
    const three = store.save("sketch.ino");
    await flushPromises();
    // Only the first write has started; the others wait their turn.
    expect(d.writes.map((w) => w.text)).toEqual(["first"]);
    d.writes[0].done({ ok: true });
    await flushPromises();
    expect(d.writes.map((w) => w.text)).toEqual(["first", "third"]);
    d.writes[1].done({ ok: true });
    await Promise.all([one, two, three]);
    expect(d.mostAtOnce()).toBe(1);
    expect(d.files["sketch.ino"]).toBe("third");
    expect(store.isDirty(doc)).toBe(false);
  });

  it("shows a failed save until a save works, and keeps the text", async () => {
    const d = disk({ "sketch.ino": "" }, false);
    const store = storeOn(d);
    const doc = await store.open("sketch.ino");
    if (typeof doc === "string") throw new Error(doc);
    doc.model.type("x");
    const saving = store.save("sketch.ino");
    await flushPromises();
    d.writes[0].done({ ok: false, message: "The disk is full." });
    await saving;
    expect(store.stateOf("sketch.ino")).toEqual({ state: "error", message: "The disk is full." });
    doc.model.type("xy");
    expect(store.stateOf("sketch.ino").state).toBe("error");
    const again = store.save("sketch.ino");
    await flushPromises();
    d.writes[1].done({ ok: true });
    await again;
    expect(store.stateOf("sketch.ino").state).toBe("saved");
    expect(d.files["sketch.ino"]).toBe("xy");
  });

  it("flushAll waits for every file's save (a build compiles what's on disk)", async () => {
    const d = disk({ "sketch.ino": "", "motor.h": "" });
    const store = storeOn(d, 10_000);
    const a = await store.open("sketch.ino");
    const b = await store.open("motor.h");
    if (typeof a === "string" || typeof b === "string") throw new Error("not opened");
    a.model.type("A");
    b.model.type("B");
    await store.flushAll();
    expect(d.files).toEqual({ "sketch.ino": "A", "motor.h": "B" });
  });

  it("opens a file once however often it's asked for at the same time", async () => {
    const d = disk({ "sketch.ino": "x" });
    const store = storeOn(d);
    const [a, b] = await Promise.all([store.open("sketch.ino"), store.open("sketch.ino")]);
    expect(a).toBe(b);
    expect(d.read).toHaveBeenCalledTimes(1);
    expect(await store.open("missing.h")).toBe("No missing.h.");
  });
});

describe("closing a tab never throws typing away", () => {
  it("saves first, and lets the model go only once that save is on disk", async () => {
    const d = disk({ "sketch.ino": "", "motor.h": "" }, false);
    const store = storeOn(d, 10_000);
    const doc = await store.open("motor.h");
    if (typeof doc === "string") throw new Error(doc);
    doc.model.type("int speed;");
    const closing = store.close("motor.h");
    await flushPromises();
    expect(doc.model.isDisposed()).toBe(false);
    d.writes[0].done({ ok: true });
    expect(await closing).toBe(true);
    expect(d.files["motor.h"]).toBe("int speed;");
    expect(doc.model.isDisposed()).toBe(true);
    expect(store.get("motor.h")).toBeUndefined();
  });

  it("keeps the file open when its save fails", async () => {
    const d = disk({ "motor.h": "" }, false);
    const store = storeOn(d, 10_000);
    const doc = await store.open("motor.h");
    if (typeof doc === "string") throw new Error(doc);
    doc.model.type("int speed;");
    const closing = store.close("motor.h");
    await flushPromises();
    d.writes[0].done({ ok: false, message: "Kiungo isn't allowed to write in the project folder." });
    expect(await closing).toBe(false);
    expect(doc.model.isDisposed()).toBe(false);
    expect(doc.model.getValue()).toBe("int speed;");
  });

  it("keeps the file when it's opened again while its save finishes", async () => {
    const d = disk({ "motor.h": "" }, false);
    const store = storeOn(d, 10_000);
    const doc = await store.open("motor.h");
    if (typeof doc === "string") throw new Error(doc);
    doc.model.type("x");
    const closing = store.close("motor.h");
    expect(await store.open("motor.h")).toBe(doc);
    await flushPromises();
    d.writes[0].done({ ok: true });
    expect(await closing).toBe(false);
    expect(doc.model.isDisposed()).toBe(false);
  });

  it("sends what's unsaved at once when the window goes, without waiting", async () => {
    vi.useFakeTimers();
    const d = disk({ "sketch.ino": "", "motor.h": "" });
    const store = storeOn(d, 400);
    const a = await store.open("sketch.ino");
    await store.open("motor.h");
    if (typeof a === "string") throw new Error(a);
    a.model.type("typed just now");
    const sent: Array<[string, string]> = [];
    store.lastWords((name, text) => sent.push([name, text]));
    expect(sent).toEqual([["sketch.ino", "typed just now"]]);
    // The delayed save was called off: the text went with the last words.
    await vi.advanceTimersByTimeAsync(1000);
    expect(d.write).not.toHaveBeenCalled();
  });
});

describe("renaming and deleting", () => {
  it("a renamed file keeps its model and saves under its new name", async () => {
    const d = disk({ "motor.h": "" });
    const store = storeOn(d, 10_000);
    const doc = await store.open("motor.h");
    if (typeof doc === "string") throw new Error(doc);
    doc.model.type("x");
    await store.settle("motor.h");
    expect(d.files["motor.h"]).toBe("x");
    store.renamed("motor.h", "drive.h");
    expect(store.get("drive.h")).toBe(doc);
    expect(store.get("motor.h")).toBeUndefined();
    doc.model.type("xy");
    await store.save("drive.h");
    expect(d.write).toHaveBeenLastCalledWith("drive.h", "xy");
  });

  it("a deleted file is let go of without saving", async () => {
    const d = disk({ "motor.h": "" });
    const store = storeOn(d, 10_000);
    const doc = await store.open("motor.h");
    if (typeof doc === "string") throw new Error(doc);
    doc.model.type("x");
    store.discard("motor.h");
    await store.flushAll();
    expect(d.write).not.toHaveBeenCalled();
    expect(doc.model.isDisposed()).toBe(true);
  });
});

// ----- keys -------------------------------------------------------------------------------

const key = (k: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });

describe("the code tab's shortcuts (EDT-07)", () => {
  it("knows VS Code's keys, with Ctrl on Windows and Linux and ⌘ on macOS", () => {
    expect(editorKeyAction(key("s", { ctrlKey: true }), false)).toBe("save");
    expect(editorKeyAction(key("s", { metaKey: true }), true)).toBe("save");
    expect(editorKeyAction(key("s", { metaKey: true }), false)).toBeNull();
    expect(editorKeyAction(key("w", { ctrlKey: true }), false)).toBe("close-tab");
    expect(editorKeyAction(key("=", { ctrlKey: true }), false)).toBe("zoom-in");
    expect(editorKeyAction(key("+", { ctrlKey: true, shiftKey: true }), false)).toBe("zoom-in");
    expect(editorKeyAction(key("-", { ctrlKey: true }), false)).toBe("zoom-out");
    expect(editorKeyAction(key("0", { ctrlKey: true }), false)).toBe("zoom-reset");
    expect(editorKeyAction(key("b", { ctrlKey: true }), false)).toBe("build");
    expect(editorKeyAction(key("u", { ctrlKey: true }), false)).toBe("upload");
  });

  it("switches tabs with Ctrl+Tab everywhere, macOS included", () => {
    expect(editorKeyAction(key("Tab", { ctrlKey: true }), true)).toBe("next-tab");
    expect(editorKeyAction(key("Tab", { ctrlKey: true, shiftKey: true }), false)).toBe("previous-tab");
  });

  it("leaves other keys alone (typing, Alt, Shift+Ctrl+S)", () => {
    expect(editorKeyAction(key("s"), false)).toBeNull();
    expect(editorKeyAction(key("s", { ctrlKey: true, altKey: true }), false)).toBeNull();
    expect(editorKeyAction(key("S", { ctrlKey: true, shiftKey: true }), false)).toBeNull();
    expect(editorKeyAction(key("k", { ctrlKey: true }), false)).toBeNull();
  });

  it("only Build and Upload work from outside the code", () => {
    expect([...PROJECT_WIDE].sort()).toEqual(["build", "upload"]);
  });

  it("doesn't fire while typing in another box (Ctrl+B and Ctrl+U in a name field)", () => {
    const editorRoot = document.createElement("div");
    const insideCode = document.createElement("textarea");
    editorRoot.append(insideCode);
    const nameField = document.createElement("input");
    const checkbox = Object.assign(document.createElement("input"), { type: "checkbox" });
    const button = document.createElement("button");
    expect(typingElsewhere(insideCode, editorRoot)).toBe(false);
    expect(typingElsewhere(nameField, editorRoot)).toBe(true);
    expect(typingElsewhere(document.createElement("textarea"), editorRoot)).toBe(true);
    expect(typingElsewhere(checkbox, editorRoot)).toBe(false);
    expect(typingElsewhere(button, editorRoot)).toBe(false);
    expect(typingElsewhere(null, editorRoot)).toBe(false);
  });
});

describe("tabs", () => {
  it("Ctrl+Tab goes round the ends", () => {
    const tabs = ["sketch.ino", "motor.h", "motor.cpp"];
    expect(neighborTab(tabs, "motor.cpp", 1)).toBe("sketch.ino");
    expect(neighborTab(tabs, "sketch.ino", -1)).toBe("motor.cpp");
    expect(neighborTab(tabs, "motor.h", 1)).toBe("motor.cpp");
    expect(neighborTab([], null, 1)).toBeNull();
  });

  it("closing a tab shows the one to its right, else the one to its left", () => {
    const tabs = ["sketch.ino", "motor.h", "motor.cpp"];
    expect(tabAfterClosing(tabs, "motor.h")).toBe("motor.cpp");
    expect(tabAfterClosing(tabs, "motor.cpp")).toBe("motor.h");
    expect(tabAfterClosing(["sketch.ino"], "sketch.ino")).toBeNull();
  });
});

// ----- problem underlines ----------------------------------------------------------------

describe("problem underlines (ERR-01)", () => {
  it("underline the whole word GCC points at, not one character", () => {
    expect(wordEnd("  digitalWrit(13, HIGH);", 3)).toBe(3 + "digitalWrit".length);
    expect(wordEnd("int x = ;", 9)).toBe(10);
    expect(wordEnd("", 1)).toBe(2);
  });

  it("only the file's own problems, with what they mean", () => {
    const marks = markersFor(
      [
        { file: "sketch.ino", path: "sketch.ino", line: 2, column: 3, severity: "error", message: "'digitalWrit' was not declared in this scope", notes: [] },
        { file: "motor.h", path: "motor.h", line: 1, column: 1, severity: "warning", message: "unused variable 'x'", notes: [] },
      ],
      "sketch.ino",
      "the Arduino Uno",
      () => "  digitalWrit(13, HIGH);",
    );
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ severity: "error", startLineNumber: 2, startColumn: 3, endColumn: 14 });
  });
});

// ----- the code font ------------------------------------------------------------------------

function fakeFonts(load: () => Promise<FontFace[]>) {
  const target = new EventTarget();
  return Object.assign(target, { load: vi.fn(load) }) as unknown as Pick<FontFaceSet, "load" | "addEventListener" | "removeEventListener"> & EventTarget;
}

describe("the code font and the caret (EDT-02)", () => {
  it("the editor waits for JetBrains Mono before it measures", async () => {
    const fonts = fakeFonts(async () => [{ family: CODE_FONT } as FontFace]);
    expect(await loadCodeFont(fonts)).toBe(true);
    expect(fonts.load).toHaveBeenCalledWith(expect.stringContaining(`"${CODE_FONT}"`), expect.any(String));
  });

  it("never waits forever for a font that won't come", async () => {
    vi.useFakeTimers();
    const fonts = fakeFonts(() => new Promise(() => undefined));
    const loading = loadCodeFont(fonts, 2500);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await loading).toBe(false);
    expect(await loadCodeFont(undefined)).toBe(false);
  });

  it("measures again when more of the code font loads, and not for other fonts", () => {
    const fonts = fakeFonts(async () => []);
    const remeasure = vi.fn();
    const stop = watchCodeFont(remeasure, fonts);
    const loaded = (family: string) => Object.assign(new Event("loadingdone"), { fontfaces: [{ family }] });
    fonts.dispatchEvent(loaded("Inter Variable"));
    expect(remeasure).not.toHaveBeenCalled();
    fonts.dispatchEvent(loaded(`"${CODE_FONT}"`));
    expect(remeasure).toHaveBeenCalledTimes(1);
    stop();
    fonts.dispatchEvent(loaded(CODE_FONT));
    expect(remeasure).toHaveBeenCalledTimes(1);
  });

  it("text size steps through whole pixels, and is remembered", () => {
    expect(stepCodeSize(DEFAULT_CODE_SIZE, "in")).toBe(15);
    expect(stepCodeSize(DEFAULT_CODE_SIZE, "out")).toBe(13);
    expect(stepCodeSize(CODE_SIZES[CODE_SIZES.length - 1], "in")).toBe(24);
    expect(stepCodeSize(11, "out")).toBe(11);
    expect(stepCodeSize(20, "reset")).toBe(DEFAULT_CODE_SIZE);
    for (const size of CODE_SIZES) expect(Number.isInteger(lineHeightFor(size))).toBe(true);
    const saved = new Map<string, string>();
    const storage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) };
    writeCodeSize(18, storage);
    expect(readCodeSize(storage)).toBe(18);
    saved.set("kiungo.desktop.code-size", "17.5");
    expect(readCodeSize(storage)).toBe(DEFAULT_CODE_SIZE);
  });
});
