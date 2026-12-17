import { describe, expect, it, vi } from "vitest";
import type { MessageBoxOptions } from "electron";
import { childGoneLine, rendererGoneDialog, watchWindow } from "../src/crash-watch.js";

type Gone = (e: unknown, d: { reason: string; exitCode: number }) => void;

function setup(answer: number | Error, destroyed: { value: boolean } = { value: false }) {
  let gone: Gone | null = null;
  const reload = vi.fn(), close = vi.fn(), warn = vi.fn();
  const ask = vi.fn((_o: MessageBoxOptions) => answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer));
  const win = {
    isDestroyed: () => destroyed.value, close,
    webContents: { on: (name: string, cb: Gone) => { if (name === "render-process-gone") gone = cb; }, reload },
  };
  watchWindow(win as unknown as Parameters<typeof watchWindow>[0], { warn, ask });
  return { die: async (reason: string, exitCode = 5) => { gone!({}, { reason, exitCode }); await new Promise((r) => setTimeout(r, 0)); }, reload, close, warn, ask };
}

describe("watchWindow", () => {
  it("logs the reason, asks, and reloads on Reload", async () => {
    const w = setup(0);
    await w.die("oom", -536870904);
    expect(w.warn).toHaveBeenCalledWith("window renderer gone: oom, exit code -536870904");
    expect(w.ask.mock.calls[0]![0].message).toBe("The window ran out of memory.");
    expect(w.reload).toHaveBeenCalledTimes(1);
    expect(w.close).not.toHaveBeenCalled();
  });

  it("closes the window on Close", async () => {
    const w = setup(1);
    await w.die("crashed");
    expect(w.reload).not.toHaveBeenCalled();
    expect(w.close).toHaveBeenCalledTimes(1);
  });

  it("a normal exit is neither logged nor asked about", async () => {
    const w = setup(0);
    await w.die("clean-exit", 0);
    expect(w.warn).not.toHaveBeenCalled();
    expect(w.ask).not.toHaveBeenCalled();
  });

  it("a window already destroyed is logged only", async () => {
    const w = setup(0, { value: true });
    await w.die("killed");
    expect(w.warn).toHaveBeenCalledTimes(1);
    expect(w.ask).not.toHaveBeenCalled();
  });

  it("a dialog that fails is logged, not thrown", async () => {
    const w = setup(new Error("no window"));
    await w.die("crashed");
    expect(w.warn).toHaveBeenLastCalledWith("reload dialog failed: no window");
    expect(w.reload).not.toHaveBeenCalled();
  });

  it("the first button is the reload, the default one", () => {
    expect(rendererGoneDialog("crashed")).toMatchObject({ buttons: ["Reload", "Close"], defaultId: 0, cancelId: 1 });
  });
});

describe("childGoneLine", () => {
  it("names the process and the reason, nothing on a normal exit", () => {
    expect(childGoneLine({ type: "GPU", reason: "crashed", exitCode: 3 })).toBe("child process gone: GPU, crashed, exit code 3");
    expect(childGoneLine({ type: "Utility", reason: "oom", exitCode: 1, name: "Network Service" })).toBe("child process gone: Utility (Network Service), oom, exit code 1");
    expect(childGoneLine({ type: "GPU", reason: "clean-exit", exitCode: 0 })).toBeNull();
  });
});
