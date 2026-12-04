/**
 * Saving before the window goes. Parts of the interface that keep unsaved
 * work for a moment (the code editor saves just after typing stops) register
 * a flush here; when main is about to close the window or restart to update,
 * it asks ("app:flush"), every flush runs, and the answer goes back.
 */
import { invoke } from "./ipc";

const flushers = new Set<() => Promise<void>>();

/** Run `flush` before the window closes; returns a function that stops. */
export function onFlush(flush: () => Promise<void>): () => void {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
}

/** Finish every registered save (one that fails doesn't stop the others). */
export async function flushAll(): Promise<void> {
  await Promise.allSettled([...flushers].map((flush) => flush()));
}

/** Answer main's requests to finish saving. Call once, for the app. */
export function answerFlushRequests(): () => void {
  return window.kiungo.on("app:flush", ({ id }) => {
    void flushAll().finally(() => void invoke("app:flushed", id).catch(() => undefined));
  });
}
