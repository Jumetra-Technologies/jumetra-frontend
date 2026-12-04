/**
 * The sketch's open files as documents (EDT-01, EDT-04): each one's text, what
 * was last written to disk, and its own save queue. This knows nothing about
 * React and only a little about Monaco (a model with text that changes), so it
 * can be tested on its own.
 *
 * Saves follow typing by a short delay. Each file's saves run one after the
 * other, always writing the newest text, and a file is only let go of (its
 * tab closed, the window shut) once its last save has finished: typing is
 * never thrown away while a save waits its turn.
 */

/** The little of a Monaco text model the store uses. */
export interface TextModel {
  getValue(): string;
  isDisposed(): boolean;
  dispose(): void;
  onDidChangeContent(listener: () => void): { dispose(): void };
}

export type SaveState = { state: "saved" | "unsaved" | "saving" | "error"; message?: string };
export type WriteResult = { ok: true } | { ok: false; message: string };
export type ReadResult = { ok: true; content: string } | { ok: false; message: string };

export interface Doc<M extends TextModel> {
  /** Never reused, so a renamed file's old name is free for a new one at once. */
  readonly id: number;
  name: string;
  readonly model: M;
  /** The text last written to disk. */
  saved: string;
  state: SaveState;
  /** Cursor and scroll, kept while another file is shown. */
  view: unknown;
}

export interface DocumentStoreOptions<M extends TextModel> {
  read(name: string): Promise<ReadResult>;
  write(name: string, text: string): Promise<WriteResult>;
  /** Make the model for a file's text. `id` is the document's own, for an address that never changes. */
  createModel(text: string, name: string, id: number): M;
  /** The user typed in a file. */
  onEdit?(name: string): void;
  /** Milliseconds between the last keystroke and the save. */
  delayMs?: number;
}

/** Saves follow typing by this much; switching file, leaving the editor, Ctrl+S, closing or a build save at once. */
export const SAVE_DELAY_MS = 400;

interface Internal<M extends TextModel> extends Doc<M> {
  timer?: ReturnType<typeof setTimeout>;
  /** The save that's running or waiting, if any; each new one goes after it. */
  queue: Promise<void>;
  watch: { dispose(): void };
  /** Its tab was closed and it's finishing its save; opening it again keeps it. */
  closing: boolean;
}

export class DocumentStore<M extends TextModel> {
  private readonly docs = new Map<string, Internal<M>>();
  private readonly loading = new Map<string, Promise<Internal<M> | string>>();
  private readonly listeners = new Set<() => void>();
  private nextId = 1;
  private version = 0;

  constructor(private readonly opts: DocumentStoreOptions<M>) {}

  // ----- reading ------------------------------------------------------------------------

  get(name: string): Doc<M> | undefined {
    return this.docs.get(name);
  }

  all(): Doc<M>[] {
    return [...this.docs.values()];
  }

  /** The file whose model this is. */
  byModel(model: unknown): Doc<M> | undefined {
    for (const doc of this.docs.values()) if (doc.model === model) return doc;
    return undefined;
  }

  stateOf(name: string): SaveState {
    return this.docs.get(name)?.state ?? { state: "saved" };
  }

  isDirty(doc: Doc<M>): boolean {
    return !doc.model.isDisposed() && doc.model.getValue() !== doc.saved;
  }

  /** For useSyncExternalStore: changes whenever a file's save state does. */
  snapshot = (): number => this.version;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  private setState(doc: Internal<M>, state: SaveState) {
    if (doc.state.state === state.state && doc.state.message === state.message) return;
    doc.state = state;
    this.changed();
  }

  // ----- opening ------------------------------------------------------------------------

  /** Load a file (once, however often it's asked for at the same time); its error message if it can't be read. */
  open(name: string): Promise<Doc<M> | string> {
    const open = this.docs.get(name);
    if (open) {
      open.closing = false;
      return Promise.resolve(open);
    }
    const pending = this.loading.get(name);
    if (pending) return pending;
    const load = this.opts
      .read(name)
      .then((read): Internal<M> | string => {
        if (!read.ok) return read.message;
        const already = this.docs.get(name);
        if (already) return already;
        const id = this.nextId++;
        const model = this.opts.createModel(read.content, name, id);
        const doc: Internal<M> = { id, name, model, saved: read.content, state: { state: "saved" }, view: null, queue: Promise.resolve(), watch: { dispose() {} }, closing: false };
        doc.watch = model.onDidChangeContent(() => this.edited(doc));
        this.docs.set(name, doc);
        this.changed();
        return doc;
      })
      .catch(() => `Couldn't open ${name}.`)
      .finally(() => this.loading.delete(name));
    this.loading.set(name, load);
    return load;
  }

  private edited(doc: Internal<M>) {
    this.opts.onEdit?.(doc.name);
    if (doc.timer) clearTimeout(doc.timer);
    doc.timer = setTimeout(() => void this.save(doc.name), this.opts.delayMs ?? SAVE_DELAY_MS);
    // An error stays shown until a save works.
    if (doc.state.state !== "error") this.setState(doc, { state: "unsaved" });
  }

  // ----- saving -------------------------------------------------------------------------

  /** Save a file now (after any save already running), and wait until its newest text is on disk or has failed. */
  save(name: string): Promise<void> {
    const doc = this.docs.get(name);
    if (!doc) return Promise.resolve();
    return this.enqueue(doc);
  }

  private enqueue(doc: Internal<M>): Promise<void> {
    if (doc.timer) clearTimeout(doc.timer);
    doc.timer = undefined;
    doc.queue = doc.queue.then(() => this.writeNewest(doc));
    return doc.queue;
  }

  private async writeNewest(doc: Internal<M>): Promise<void> {
    if (doc.model.isDisposed()) return;
    const text = doc.model.getValue();
    if (text === doc.saved) {
      if (!doc.timer) this.setState(doc, { state: "saved" });
      return;
    }
    this.setState(doc, { state: "saving" });
    const result = await this.opts.write(doc.name, text).catch((): WriteResult => ({ ok: false, message: `Couldn't save ${doc.name}.` }));
    if (!result.ok) {
      this.setState(doc, { state: "error", message: result.message });
      return;
    }
    doc.saved = text;
    // More typing while it was written has its own save coming.
    this.setState(doc, { state: this.isDirty(doc) ? "unsaved" : "saved" });
  }

  /** Save every file that has changes, and wait for all of them (a build compiles what's on disk). */
  async flushAll(): Promise<void> {
    await Promise.all([...this.docs.values()].map((doc) => this.enqueue(doc)));
  }

  /** The window is going: send every unsaved file's text now, without waiting for anything. */
  lastWords(send: (name: string, text: string) => void): void {
    for (const doc of this.docs.values()) {
      if (doc.timer) clearTimeout(doc.timer);
      doc.timer = undefined;
      if (this.isDirty(doc)) send(doc.name, doc.model.getValue());
    }
  }

  // ----- closing, renaming, removing --------------------------------------------------

  /**
   * Close a file: it's saved first, and its model goes only after that save
   * has finished. False if it stays open: its save failed (the text is kept,
   * not lost), or it was opened again meanwhile.
   */
  async close(name: string): Promise<boolean> {
    const doc = this.docs.get(name);
    if (!doc) return true;
    doc.closing = true;
    await this.enqueue(doc);
    // Typed into again while saving (it was still shown): save that too.
    if (this.isDirty(doc) && doc.state.state !== "error") await this.enqueue(doc);
    if (!doc.closing || this.docs.get(doc.name) !== doc || this.isDirty(doc)) {
      doc.closing = false;
      return false;
    }
    this.docs.delete(doc.name);
    this.release(doc);
    this.changed();
    return true;
  }

  /** Before a file is renamed or deleted on disk: no save may land on it in the meantime. */
  async settle(name: string): Promise<void> {
    const doc = this.docs.get(name);
    if (!doc) return;
    await this.enqueue(doc);
  }

  /** The file was renamed on disk: same text, same history, same address. */
  renamed(from: string, to: string): void {
    const doc = this.docs.get(from);
    if (!doc || from === to) return;
    this.docs.delete(from);
    doc.name = to;
    this.docs.set(to, doc);
    this.changed();
  }

  /** The file was deleted on disk: let it go without saving. */
  discard(name: string): void {
    const doc = this.docs.get(name);
    if (!doc) return;
    if (doc.timer) clearTimeout(doc.timer);
    doc.timer = undefined;
    this.docs.delete(name);
    this.release(doc);
    this.changed();
  }

  /** The editor is going (another project, or the code was hidden): send what's unsaved, then let every model go. */
  dispose(send: (name: string, text: string) => void): void {
    this.lastWords(send);
    for (const doc of this.docs.values()) this.release(doc);
    this.docs.clear();
    this.listeners.clear();
  }

  private release(doc: Internal<M>) {
    if (doc.timer) clearTimeout(doc.timer);
    doc.watch.dispose();
    if (!doc.model.isDisposed()) doc.model.dispose();
  }
}
