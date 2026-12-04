/**
 * The code font, and why the caret stays between characters (EDT-02).
 *
 * Monaco places the caret, the selection and the word highlight from
 * character widths it measures when the editor is made. If the code font
 * hasn't loaded yet, it measures the stand-in font (Consolas is narrower than
 * JetBrains Mono) and every character puts the caret a little further behind
 * the text drawn later, until it sits on the letters. Three things stop that:
 *
 * 1. The editor is only made once the code font has loaded (`loadCodeFont`).
 * 2. Monaco places the caret from the text as drawn on screen, not from the
 *    cached widths (`disableMonospaceOptimizations` in the editor's options).
 * 3. If a part of the font loads later (other alphabets come in separate
 *    files), the editor measures again, for the code font only (`watchCodeFont`).
 *
 * Whole-pixel sizes keep each character a whole number of device pixels at
 * 100% and close to it at 125% and 150%.
 */

/** The family name @fontsource-variable/jetbrains-mono gives the font. */
export const CODE_FONT = "JetBrains Mono Variable";
export const CODE_FONT_FAMILY = `"${CODE_FONT}", Consolas, "Cascadia Mono", Menlo, monospace`;

/** Text sizes for Ctrl+= and Ctrl+−, in pixels. */
export const CODE_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 22, 24] as const;
export const DEFAULT_CODE_SIZE = 14;
const SIZE_KEY = "kiungo.desktop.code-size";

/** Lines a half again as tall as the text, in whole pixels. */
export const lineHeightFor = (size: number): number => Math.round(size * 1.5);

/** The next size up or down from `size`, or the default. */
export function stepCodeSize(size: number, step: "in" | "out" | "reset"): number {
  if (step === "reset") return DEFAULT_CODE_SIZE;
  if (step === "in") return CODE_SIZES.find((s) => s > size) ?? CODE_SIZES[CODE_SIZES.length - 1];
  return [...CODE_SIZES].reverse().find((s) => s < size) ?? CODE_SIZES[0];
}

export function readCodeSize(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): number {
  try {
    const size = Number(storage?.getItem(SIZE_KEY));
    return (CODE_SIZES as readonly number[]).includes(size) ? size : DEFAULT_CODE_SIZE;
  } catch {
    return DEFAULT_CODE_SIZE;
  }
}

export function writeCodeSize(size: number, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(SIZE_KEY, String(size));
  } catch {
    // Remembering the size is a convenience.
  }
}

type Fonts = Pick<FontFaceSet, "load" | "addEventListener" | "removeEventListener">;

const fontSet = (): Fonts | undefined => (typeof document !== "undefined" && "fonts" in document ? document.fonts : undefined);

/**
 * Load the code font before the editor is made. Resolves true once it has
 * loaded, false if it can't (then the stand-in font is measured and drawn
 * alike, which is still right). Never waits longer than `timeoutMs`.
 */
export async function loadCodeFont(fonts: Fonts | undefined = fontSet(), timeoutMs = 2500): Promise<boolean> {
  if (!fonts) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    // A font only loads once something asks for it: ask for the letters, digits and signs code uses.
    const loaded = fonts.load(`${DEFAULT_CODE_SIZE}px "${CODE_FONT}"`, "abcxyzABC0123{}();=").then(
      (faces) => faces.length > 0,
      () => false,
    );
    return await Promise.race([loaded, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Call `onLoaded` whenever another part of the code font finishes loading (not for any other font). */
export function watchCodeFont(onLoaded: () => void, fonts: Fonts | undefined = fontSet()): () => void {
  if (!fonts) return () => undefined;
  const listener = (event: Event) => {
    const faces = (event as FontFaceSetLoadEvent).fontfaces ?? [];
    if (faces.some((face) => face.family.replace(/["']/g, "") === CODE_FONT)) onLoaded();
  };
  fonts.addEventListener("loadingdone", listener);
  return () => fonts.removeEventListener("loadingdone", listener);
}
