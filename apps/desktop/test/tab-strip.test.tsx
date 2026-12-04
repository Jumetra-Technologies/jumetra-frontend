import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SaveState } from "../src/renderer/src/editor/documents";
import { TabStrip } from "../src/renderer/src/editor/TabStrip";

afterEach(cleanup);

const files = [
  { name: "sketch.ino", main: true },
  { name: "motor.h", main: false },
  { name: "motor.cpp", main: false },
];

function strip(tabs: string[], states: Record<string, SaveState["state"]> = {}) {
  const props = {
    onSelect: vi.fn(),
    onClose: vi.fn(),
    onCloseOthers: vi.fn(),
    onRename: vi.fn(),
    onTrash: vi.fn(),
    onOpen: vi.fn(),
    onNew: vi.fn(),
  };
  render(<TabStrip tabs={tabs} active={tabs[0]} files={files as never} stateOf={(n) => ({ state: states[n] ?? "saved" })} {...props} />);
  return props;
}

describe("the tab strip (EDT-01)", () => {
  it("closes a tab in one click on its ×", () => {
    const props = strip(["sketch.ino", "motor.h"]);
    fireEvent.click(screen.getByTestId("close-motor.h"));
    expect(props.onClose).toHaveBeenCalledWith("motor.h");
    expect(props.onSelect).not.toHaveBeenCalled();
  });

  it("closes a tab with a middle-click", () => {
    const props = strip(["sketch.ino", "motor.h"]);
    fireEvent(screen.getByTestId("tab-motor.h").parentElement!, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    expect(props.onClose).toHaveBeenCalledWith("motor.h");
  });

  it("the last open tab has no ×", () => {
    strip(["sketch.ino"]);
    expect(screen.queryByTestId("close-sketch.ino")).toBeNull();
  });

  it("says when a file has changes not yet on disk", () => {
    strip(["sketch.ino", "motor.h"], { "motor.h": "unsaved" });
    expect(screen.getByTestId("tab-motor.h").parentElement!.textContent).toContain("unsaved changes");
  });

  it("files that aren't open are one click away, beside New file", () => {
    const props = strip(["sketch.ino", "motor.h"]);
    expect(screen.getByText("1 more")).toBeTruthy();
    fireEvent.click(screen.getByTestId("editor-new-file"));
    expect(props.onNew).toHaveBeenCalled();
  });
});
