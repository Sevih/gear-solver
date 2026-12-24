import { afterEach, describe, expect, it, vi } from "vitest";
import type { MessageBoxOptions } from "electron";
import { childGoneLine, rendererGoneDialog, rendererGoneLine, SAMPLE_MS, watchWindow, type MemorySample } from "../src/crash-watch.js";

type Gone = (e: unknown, d: { reason: string; exitCode: number }) => void;

function setup(answer: number | Error, destroyed: { value: boolean } = { value: false }, offer = false) {
  let gone: Gone | null = null;
  const reload = vi.fn(), close = vi.fn(), warn = vi.fn();
  const ask = vi.fn((_o: MessageBoxOptions) => answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer));
  const memory = vi.fn((): MemorySample | null => null);
  let closed: () => void = () => {};
  const win = {
    once: (_name: string, cb: () => void) => { closed = cb; },
    isDestroyed: () => destroyed.value, close,
    webContents: { on: (name: string, cb: Gone) => { if (name === "render-process-gone") gone = cb; }, reload },
  };
  watchWindow(win as unknown as Parameters<typeof watchWindow>[0], { warn, memory, ask, offerCores: () => offer });
  return { memory, closeWindow: () => closed(), die: async (reason: string, exitCode = 5) => { gone!({}, { reason, exitCode }); await new Promise((r) => setTimeout(r, 0)); }, reload, close, warn, ask };
}

describe("watchWindow", () => {
  it("logs the reason, asks, and reloads on Reload", async () => {
    const w = setup(0);
    await w.die("oom", -536870904);
    expect(w.warn).toHaveBeenCalledWith("window renderer gone: oom, exit code -536870904 (0xE0000008, out of memory)");
    expect(w.ask.mock.calls[0]![0].message).toBe("The window ran out of memory.");
    expect(w.reload).toHaveBeenCalledTimes(1);
    expect(w.close).not.toHaveBeenCalled();
  });

  describe("the memory before the crash", () => {
    afterEach(() => { vi.useRealTimers(); });

    it("writes the last minute, starts over after it, and stops with the window", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const w = setup(0);
      let used = 0;
      w.memory.mockImplementation(() => ({ used: (used += 100), free: 9000.4 }));
      vi.advanceTimersByTime(14 * SAMPLE_MS);
      await w.die("crashed", -1073741819);
      expect(w.warn).toHaveBeenLastCalledWith("window renderer gone: crashed, exit code -1073741819 (0xC0000005, access violation); memory every 5 s, MB: 300 400 500 600 700 800 900 1000 1100 1200 1300 1400; machine free: 9000");
      await w.die("crashed", -36861);
      expect(w.warn).toHaveBeenLastCalledWith("window renderer gone: crashed, exit code -36861 (0xFFFF7003)");
      w.closeWindow();
      w.memory.mockClear();
      vi.advanceTimersByTime(3 * SAMPLE_MS);
      expect(w.memory).not.toHaveBeenCalled();
    });

    it("adds what the process committed where Windows tells it", () => {
      expect(rendererGoneLine({ reason: "crashed", exitCode: -1073741819 }, [{ used: 100, committed: 250.6, free: 9000 }, { used: 110, committed: 900, free: 8000 }]))
        .toBe("window renderer gone: crashed, exit code -1073741819 (0xC0000005, access violation); memory every 5 s, MB: 100 110; committed: 251 900; machine free: 8000");
    });

    it("says nothing of it when it can't be read", () => {
      expect(rendererGoneLine({ reason: "killed", exitCode: 9 }, [])).toBe("window renderer gone: killed, exit code 9");
    });
  });

  describe("the efficiency cores, after a crash", () => {
    afterEach(() => { vi.useRealTimers(); });
    /** The dialog's text after a crash, the window using `perSecond` cores. */
    async function detail(perSecond: number, offer: boolean, reason = "crashed") {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const w = setup(0, { value: false }, offer);
      let cpu = 0;
      w.memory.mockImplementation(() => ({ used: 1, free: 1, cpu: (cpu += perSecond * SAMPLE_MS / 1000) }));
      vi.advanceTimersByTime(2 * SAMPLE_MS);
      await w.die(reason);
      return w.ask.mock.calls[0]![0].detail;
    }
    const HINT = "Settings › Solver › Processor cores › Efficiency cores only";
    it("proposed when a solve was running and the setting is off", async () => {
      expect(await detail(20, true)).toContain(HINT);
    });
    it("not proposed otherwise", async () => {
      expect(await detail(0.5, true)).not.toContain(HINT);
      expect(await detail(20, false)).not.toContain(HINT);
      expect(await detail(20, true, "oom")).not.toContain(HINT);
    });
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
