import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Package, Plus, Search, Trash2 } from "lucide-react";
import type { LibraryInfo } from "@kiungo/api";
import type { ProfileLibrary } from "@kiungo/core/build";
import { invoke } from "../ipc";

/** The sketch's libraries (BLD-04): the ones it uses, and finding more. */
export function LibrariesTab({ projectPath, onChanged }: { projectPath: string; onChanged: () => void }) {
  const [pinned, setPinned] = useState<ProfileLibrary[] | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<LibraryInfo[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const searchSeq = useRef(0);

  useEffect(() => {
    let live = true;
    void invoke("libraries:list", projectPath).then((l) => live && setPinned(l));
    return () => {
      live = false;
    };
  }, [projectPath]);

  const search = async (q: string) => {
    const seq = ++searchSeq.current;
    setBusy("search");
    setMessage(null);
    const result = await invoke("libraries:search", q).catch(() => ({ ok: false as const, message: "The library search didn't work. Try again." }));
    if (seq !== searchSeq.current) return;
    setBusy(null);
    if (!result.ok) return setMessage(result.message);
    setFound(result.libraries);
  };

  const change = async (name: string, action: "add" | "remove", version?: string) => {
    setBusy(name);
    setMessage(null);
    const result = action === "add" ? await invoke("libraries:add", projectPath, name, version) : await invoke("libraries:remove", projectPath, name);
    setBusy(null);
    if (!result.ok) return setMessage(result.message);
    setPinned(result.libraries);
    onChanged();
  };

  const has = (name: string) => pinned?.some((l) => l.name.toLowerCase() === name.toLowerCase());

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="libraries">
      <form
        className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim()) void search(query);
        }}
      >
        <Search className="size-3.5 text-muted" aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a library: servo, lcd, neopixel"
          aria-label="Find a library"
          className="h-7 min-w-0 flex-1 rounded-[6px] bg-transparent px-1 text-[12.5px] outline-none focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--primary)_40%,transparent)]"
          data-testid="library-search"
        />
        {busy === "search" ? <Loader2 className="size-3.5 animate-spin text-muted" aria-label="Searching" /> : null}
      </form>
      {message ? (
        <p role="alert" className="flex shrink-0 items-start gap-2 border-b border-border px-3 py-2 text-[12.5px] text-danger">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {message}
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {found ? (
          <ul aria-label="Search results">
            {found.length === 0 ? <li className="px-3 py-3 text-[12.5px] text-muted">No library for AVR boards matches “{query}”.</li> : null}
            {found.map((lib) => (
              <li key={lib.name} className="flex items-start gap-2 border-b border-border px-3 py-2" data-testid="library-result">
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] text-foreground">
                    {lib.name} <span className="text-muted">{lib.version}</span>
                  </p>
                  <p className="truncate text-[11.5px] text-muted" title={lib.sentence}>
                    {lib.sentence || lib.author}
                  </p>
                </div>
                {has(lib.name) ? (
                  <span className="h-7 shrink-0 px-2 text-[12px] leading-7 text-muted">Added</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void change(lib.name, "add", lib.version)}
                    disabled={busy !== null}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[7px] border border-border px-2 text-[12px] font-medium hover:bg-muted-bg disabled:opacity-50"
                  >
                    {busy === lib.name ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
                    Add
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        <ul aria-label="Libraries in this sketch">
          {pinned && pinned.length === 0 && !found ? <li className="px-3 py-3 text-[12.5px] text-muted">This sketch uses no extra libraries. Find one above, or build: a missing library shows up as a problem you can add in one click.</li> : null}
          {(found ? [] : (pinned ?? [])).map((lib) => (
            <li key={lib.name} className="flex items-center gap-2 border-b border-border px-3 py-2" data-testid="library-pinned">
              <Package className="size-3.5 shrink-0 text-muted" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-[12.5px]">
                {lib.name} <span className="text-muted">{lib.version}</span>
                {lib.dependency ? <span className="ml-1.5 text-[11.5px] text-muted">needed by another library</span> : null}
              </span>
              {lib.dependency ? null : (
                <button
                  type="button"
                  onClick={() => void change(lib.name, "remove")}
                  disabled={busy !== null}
                  aria-label={`Remove ${lib.name}`}
                  title="Remove from this sketch"
                  className="flex size-7 items-center justify-center rounded-[7px] text-muted hover:bg-muted-bg hover:text-danger disabled:opacity-50"
                >
                  {busy === lib.name ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                </button>
              )}
            </li>
          ))}
        </ul>
        {found ? (
          <button type="button" onClick={() => setFound(null)} className="px-3 py-2 text-[12px] font-medium text-primary">
            {"Back to this sketch's libraries"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
