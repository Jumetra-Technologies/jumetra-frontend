#!/usr/bin/env node
/**
 * EDT-02: does the caret sit between the letters, however long the line?
 *
 *   npm run build -w @kiungo/desktop && node apps/desktop/scripts/measure-caret.mjs [--json out.json]
 *
 * Makes a small test project in a temporary folder, starts the built app with
 * its own temporary settings (your projects and recent list are untouched),
 * opens the code, types a long line and puts the caret at several places
 * along it. At each one it compares where the caret is drawn with where the
 * letters are drawn, in screen pixels. The target is under 1 pixel everywhere,
 * at every text size.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};
const jsonOut = flag("--json", null);
const port = Number(flag("--port", 9341));

if (!existsSync(join(root, "out", "main", "index.js"))) {
  console.error("Build the app first: npm run build -w @kiungo/desktop");
  process.exit(1);
}
if (typeof WebSocket === "undefined") {
  console.error("This script needs Node 22 or later (it uses Node's built-in WebSocket).");
  process.exit(1);
}

// 1. A throwaway home for the app, with a small test project on its recent list.
const work = mkdtempSync(join(tmpdir(), "kiungo-measure-caret-"));
const project = join(work, "Caret test");
const userData = join(work, "userdata");
mkdirSync(userData, { recursive: true });
await new Promise((resolve, reject) => {
  const make = spawn(process.execPath, ["--import", "tsx", join(root, "scripts", "make-stress-project.ts"), project], { cwd: root, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, STRESS_PARTS: "1", STRESS_WIRES: "0" } });
  make.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`make-stress-project exited with ${code}`))));
});
writeFileSync(join(userData, "recent-projects.json"), JSON.stringify([{ path: project, openedAt: new Date().toISOString() }]));

// 2. Start the app with remote debugging, so this script can drive it.
const electron = createRequire(import.meta.url)("electron");
const useXvfb = process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
const appArgs = [...(process.platform === "linux" ? ["--no-sandbox"] : []), `--remote-debugging-port=${port}`, `--user-data-dir=${userData}`, root];
const child = spawn(useXvfb ? "xvfb-run" : electron, useXvfb ? ["-a", "-s", "-screen 0 1440x900x24", electron, ...appArgs] : appArgs, { cwd: root, stdio: "ignore", detached: useXvfb });
const quit = () => {
  try {
    if (useXvfb) process.kill(-child.pid, "SIGTERM");
    else child.kill();
  } catch {}
};
process.on("exit", quit);

async function connect() {
  for (let i = 0; i < 80; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((r, j) => {
          ws.addEventListener("open", r);
          ws.addEventListener("error", j);
        });
        return ws;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("The app didn't open a window.");
}

const ws = await connect();
let nextId = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const id = ++nextId;
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const reply = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description ?? "Script error");
  return reply.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (expression, what) => {
  for (let i = 0; i < 120; i++) {
    if (await evaluate(expression)) return;
    await sleep(250);
  }
  const shown = await evaluate("document.body.innerText.slice(0, 400)").catch(() => "?");
  throw new Error(`Timed out waiting for ${what}. The window shows: ${shown}`);
};
const KEYS = { End: 35, Home: 36, ArrowLeft: 37, Enter: 13, "=": 187, "-": 189, "0": 48 };
const press = async (key, modifiers = 0) => {
  const code = { "=": "Equal", "-": "Minus", "0": "Digit0" }[key] ?? key;
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, windowsVirtualKeyCode: KEYS[key], modifiers });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: KEYS[key], modifiers });
};
const CTRL = process.platform === "darwin" ? 4 : 2;

// Where the caret is drawn (the middle of its 2-pixel line), and where the letter at the caret's column starts, on the caret's line.
const MEASURE = `(() => {
  const ed = document.querySelector('[data-testid=code-editor] .monaco-editor');
  const cursor = ed.querySelector('.cursors-layer .cursor');
  const c = cursor.getBoundingClientRect();
  const line = [...ed.querySelectorAll('.view-lines .view-line')].find((l) => { const r = l.getBoundingClientRect(); return c.top + c.height / 2 > r.top && c.top + c.height / 2 < r.bottom; });
  const status = document.querySelector('[data-testid=editor-caret]').textContent;
  const column = Number(/Col (\\d+)/.exec(status)[1]);
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  const texts = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n);
  let offset = column - 1;
  const range = document.createRange();
  let x = null;
  for (const t of texts) {
    const len = t.textContent.length;
    if (offset < len) { range.setStart(t, offset); range.setEnd(t, offset + 1); x = range.getBoundingClientRect().left; break; }
    if (offset === len && t === texts[texts.length - 1]) { range.setStart(t, len - 1); range.setEnd(t, len); x = range.getBoundingClientRect().right; break; }
    offset -= len;
  }
  return { column, caret: c.left + c.width / 2, width: c.width, letter: x, font: getComputedStyle(line).fontFamily, size: getComputedStyle(line).fontSize };
})()`;

const LINE = "  digitalWrite(LED_BUILTIN, HIGH); // " + "the quick brown fox jumps over the lazy dog ".repeat(2);

try {
  // 3. Open the project and the code.
  await waitFor("[...document.querySelectorAll('nav a, nav button, aside a, aside button')].some((e) => e.textContent.trim() === 'Projects')", "Home");
  await evaluate("[...document.querySelectorAll('nav a, nav button, aside a, aside button')].find((e) => e.textContent.trim() === 'Projects').click()");
  await waitFor("!!document.querySelector('[data-testid=project-card]')", "the project list");
  await evaluate("document.querySelector('[data-testid=project-card]').click()");
  await waitFor("!!document.querySelector('[data-testid=toggle-code]')", "the project");
  await evaluate("document.querySelector('[data-testid=toggle-code]').getAttribute('aria-pressed') === 'true' || document.querySelector('[data-testid=toggle-code]').click()");
  await waitFor("!!document.querySelector('[data-testid=code-editor] .view-line') && !!document.querySelector('[data-testid=editor-caret]')", "the code");
  await sleep(800);

  // 4. Type a long line at the end of the file.
  const box = await evaluate("(() => { const r = document.querySelector('[data-testid=code-editor] .view-lines').getBoundingClientRect(); return { x: r.left + 40, y: r.top + 10 }; })()");
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", buttons: 0, clickCount: 1 });
  await press("End", CTRL);
  await press("Enter");
  await send("Input.insertText", { text: LINE });
  await sleep(400);

  // 5. At each text size, put the caret at several places along the line and measure.
  const samples = [];
  for (const zoom of [null, "=", "=", "-", "-", "-"]) {
    if (zoom) await press(zoom, CTRL);
    await sleep(500);
    await press("End");
    for (let i = 0; i < 5; i++) {
      await sleep(120);
      const m = await evaluate(MEASURE);
      samples.push({ ...m, error: m.letter === null ? null : Math.round((m.caret - m.letter) * 100) / 100 });
      for (let k = 0; k < 20; k++) await press("ArrowLeft");
    }
  }
  const errors = samples.map((s) => s.error).filter((e) => e !== null);
  const worst = Math.max(...errors.map(Math.abs));
  const pass = errors.length === samples.length && worst < 1;
  console.log(`\nCaret against the letters, ${samples.length} places on a ${LINE.length}-character line, at ${new Set(samples.map((s) => s.size)).size} text sizes`);
  for (const s of samples) console.log(`  ${s.size.padEnd(5)} col ${String(s.column).padStart(3)}: caret ${s.caret.toFixed(2)}, letter ${s.letter?.toFixed(2)}, off by ${s.error} px`);
  console.log(`  Font: ${samples[0]?.font}; caret ${samples[0]?.width} px wide`);
  const drift = Math.max(...[...new Set(samples.map((s) => s.size))].map((size) => {
    const at = samples.filter((s) => s.size === size && s.error !== null).map((s) => s.error);
    return Math.max(...at) - Math.min(...at);
  }));
  console.log(`  Drift along the line (start to end, same size): ${Math.round(drift * 100) / 100} px`);
  console.log(`  EDT-02 (caret within 1 px of the letters): ${pass ? "pass" : "not met"}, worst ${worst} px\n`);
  if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify({ samples, worst, pass }, null, 2)}\n`);
} finally {
  ws.close();
  quit();
}
process.exit(0);
