import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { onFlush } from "../flush";
import { invoke } from "../ipc";
import { DocumentStore } from "./documents";
import { languageFor, monaco } from "./monaco";

export type Model = monaco.editor.ITextModel;

/** The sketch's files, saved as they're typed, with their own save queues (see documents.ts). */
export function useDocuments(projectPath: string, onEdit: (name: string) => void) {
  const edited = useRef(onEdit);
  useEffect(() => {
    edited.current = onEdit;
  }, [onEdit]);
  const [store, setStore] = useState<DocumentStore<Model> | null>(null);
  useEffect(() => {
    const next = new DocumentStore<Model>({
      read: (name) => invoke("sketch:read", projectPath, name),
      write: (name, text) => invoke("sketch:write", projectPath, name, text),
      // Each open file has its own address, never reused, so a renamed file's old name is free at once.
      createModel: (text, name, id) => monaco.editor.createModel(text, languageFor(name), monaco.Uri.from({ scheme: "kiungo-sketch", path: `/${id}/${name}` })),
      onEdit: (name) => edited.current(name),
    });
    const send = (name: string, text: string) => void invoke("sketch:write", projectPath, name, text).catch(() => undefined);
    const lastWords = () => next.lastWords(send);
    window.addEventListener("beforeunload", lastWords);
    const stopFlush = onFlush(() => next.flushAll());
    setStore(next);
    return () => {
      window.removeEventListener("beforeunload", lastWords);
      stopFlush();
      next.dispose(send);
      setStore(null);
    };
  }, [projectPath]);
  useSyncExternalStore(store?.subscribe ?? noSubscribe, store?.snapshot ?? zero);
  return store;
}
const noSubscribe = () => () => undefined;
const zero = () => 0;
