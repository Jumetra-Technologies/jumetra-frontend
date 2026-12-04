import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import type { SketchFile } from "@kiungo/api";
import { cn } from "@kiungo/ui/cn";
import { ContextMenu, Menu, type MenuEntry } from "@kiungo/ui/menu";
import { shortcut } from "../ipc";
import type { SaveState } from "./documents";

interface TabStripProps {
  tabs: readonly string[];
  active: string | null;
  /** Every file in the sketch: which is the main one, and which aren't open. */
  files: readonly SketchFile[];
  stateOf: (name: string) => SaveState;
  onSelect: (name: string) => void;
  onClose: (name: string) => void;
  onCloseOthers: (name: string) => void;
  onRename: (name: string) => void;
  onTrash: (name: string) => void;
  onOpen: (name: string) => void;
  onNew: () => void;
}

/**
 * The open files (EDT-01), as VS Code shows them: click to show, × or a
 * middle-click to close, a dot while changes aren't on disk yet, right-click
 * (or the menu key) for rename and trash. Files that aren't open are one
 * click away at the end, beside New file.
 */
export function TabStrip({ tabs, active, files, stateOf, onSelect, onClose, onCloseOthers, onRename, onTrash, onOpen, onNew }: TabStripProps) {
  const [menu, setMenu] = useState<{ name: string; at: { x: number; y: number } } | null>(null);
  const closed = files.filter((f) => !tabs.includes(f.name));

  const itemsFor = (name: string): MenuEntry[] => {
    const main = files.find((f) => f.name === name)?.main;
    return [
      { id: "close", label: "Close", shortcut: shortcut("W"), disabled: tabs.length < 2, onSelect: () => onClose(name) },
      { id: "close-others", label: "Close others", disabled: tabs.length < 2, onSelect: () => onCloseOthers(name) },
      ...(main
        ? []
        : ([
            { type: "separator", id: "sep" },
            { id: "rename", label: "Rename…", onSelect: () => onRename(name) },
            { id: "delete", label: "Move to trash…", danger: true, onSelect: () => onTrash(name) },
          ] satisfies MenuEntry[])),
    ];
  };

  const openMenu = (name: string, at: { x: number; y: number }) => setMenu({ name, at });

  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-border bg-background">
      <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto" role="tablist" aria-label="Open files">
        {tabs.map((name) => {
          const state = stateOf(name).state;
          const selected = name === active;
          const pending = state === "unsaved" || state === "saving";
          return (
            <div
              key={name}
              className={cn("group relative flex shrink-0 items-center border-r border-border", selected ? "bg-surface" : "hover:bg-muted-bg")}
              onAuxClick={(e: MouseEvent) => {
                // Middle-click closes, as in a browser or VS Code.
                if (e.button === 1 && tabs.length > 1) {
                  e.preventDefault();
                  onClose(name);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenu(name, { x: e.clientX, y: e.clientY });
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => onSelect(name)}
                onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => {
                  if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    openMenu(name, { x: r.left, y: r.bottom + 4 });
                  }
                }}
                className={cn("h-full pl-3 pr-1.5 font-mono text-[12px]", selected ? "text-foreground" : "text-muted", state === "error" && "text-danger")}
                data-testid={`tab-${name}`}
              >
                {name}
              </button>
              {tabs.length > 1 ? (
                <button
                  type="button"
                  onClick={() => onClose(name)}
                  aria-label={`Close ${name}`}
                  title={`Close (${shortcut("W")})`}
                  tabIndex={-1}
                  className={cn(
                    "mr-1.5 flex size-5 items-center justify-center rounded-[5px] text-muted hover:bg-muted-bg hover:text-foreground",
                    // Shown on the active tab and on hover; a dot stands in while changes are being saved.
                    !selected && !pending && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                  )}
                  data-testid={`close-${name}`}
                >
                  {pending ? <span className="size-2 rounded-full bg-current group-hover:hidden" aria-hidden /> : null}
                  <X className={cn("size-3.5", pending && "hidden group-hover:block")} aria-hidden />
                </button>
              ) : pending || state === "error" ? (
                <span className={cn("mr-2.5 size-2 rounded-full", state === "error" ? "bg-danger" : "bg-muted")} aria-hidden />
              ) : (
                <span className="w-1.5" />
              )}
              {pending ? <span className="sr-only">, unsaved changes</span> : state === "error" ? <span className="sr-only">, not saved</span> : null}
            </div>
          );
        })}
      </div>
      {closed.length ? (
        <Menu
          label="Open another file"
          title="Open another file"
          items={closed.map((f) => ({ id: f.name, label: f.name, onSelect: () => onOpen(f.name) }))}
          align="end"
          buttonClassName="flex h-full items-center gap-1 px-2.5 text-[12px] font-medium text-muted hover:bg-muted-bg hover:text-foreground"
        >
          {closed.length} more
          <ChevronDown className="size-3.5" aria-hidden />
        </Menu>
      ) : null}
      <button type="button" onClick={onNew} title="New file" aria-label="New file" className="flex w-9 shrink-0 items-center justify-center border-l border-border text-muted hover:bg-muted-bg hover:text-foreground" data-testid="editor-new-file">
        <Plus className="size-4" aria-hidden />
      </button>
      <ContextMenu at={menu?.at ?? null} items={menu ? itemsFor(menu.name) : []} onClose={() => setMenu(null)} />
    </div>
  );
}
