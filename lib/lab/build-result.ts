import type { Diagnostic } from "@kiungo/core/build";

/**
 * What a build of the sketch returns: the compile service's answer on the website.
 * It was `@kiungo/api`'s, the desktop app's contract, which moved to the kiungo repository
 * with the app; the website keeps its own copy of the shape it reads.
 */
export interface BuildResult {
  ok: boolean;
  /** Compiler and linker problems, mapped to the sketch's files and lines. */
  diagnostics: Diagnostic[];
  /** The program as Intel HEX, when the build worked. */
  hex?: string;
  flash?: { used: number; max: number };
  ram?: { used: number; max: number };
  durationMs: number;
  /** Why the build couldn't run at all (no Arduino CLI, no internet the first time), in plain words. */
  message?: string;
  /** Nothing in the sketch changed since the last good build, so that one was used. */
  cached?: boolean;
  /** A Hybrid build: what Kiungo's layer adds over the sketch alone (HWT-02, HWT-04). */
  overhead?: { flash: number; ram: number };
  /** A Hybrid build: the Ship build's use, the sketch without Kiungo: what the board runs in the end (HWT-03). */
  ship?: { flash: { used: number; max: number }; ram: { used: number; max: number } };
  /** Everything the compiler said, for the build log. */
  log: string;
}
