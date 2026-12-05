import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { boxOf, coverage, inBox, intersectionArea } from "./geometry";
import { TASKS_VISION_VERSION, WASM_BASE, withTimeout } from "./mediapipe";

describe("geometry", () => {
  it("boxOf bounds the points and is null for none", () => {
    expect(boxOf([])).toBeNull();
    expect(boxOf([{ x: 0.2, y: 0.5 }, { x: 0.4, y: 0.1 }])).toEqual({ x0: 0.2, y0: 0.1, x1: 0.4, y1: 0.5 });
  });

  it("coverage is the share of the target covered, 0 when apart", () => {
    const face = { x0: 0, y0: 0, x1: 1, y1: 1 };
    expect(coverage({ x0: 0.5, y0: 0, x1: 2, y1: 1 }, face)).toBeCloseTo(0.5);
    expect(coverage({ x0: -1, y0: -1, x1: 2, y1: 2 }, face)).toBe(1);
    expect(coverage({ x0: 2, y0: 2, x1: 3, y1: 3 }, face)).toBe(0);
    expect(intersectionArea({ x0: 0, y0: 0, x1: 1, y1: 1 }, { x0: 1, y0: 0, x1: 2, y1: 1 })).toBe(0);
  });

  it("inBox honours the margin", () => {
    const b = { x0: 0, y0: 0, x1: 1, y1: 1 };
    expect(inBox({ x: 1.05, y: 0.5 }, b)).toBe(false);
    expect(inBox({ x: 1.05, y: 0.5 }, b, 0.1)).toBe(true);
  });
});

describe("mediapipe loader config", () => {
  it("pins the WASM to the installed @mediapipe/tasks-vision version (JS and WASM must match)", () => {
    const pkg = JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, "../../node_modules/@mediapipe/tasks-vision/package.json"), "utf8"),
    ) as { version: string };
    expect(TASKS_VISION_VERSION).toBe(pkg.version);
    expect(WASM_BASE).toContain(`@${pkg.version}/wasm`);
  });

  it("withTimeout rejects a slow promise and passes a fast one through", async () => {
    await expect(withTimeout(new Promise(() => {}), 10)).rejects.toThrow(/timed out/);
    await expect(withTimeout(Promise.resolve(7), 1000)).resolves.toBe(7);
  });
});

describe("MediaPipe telemetry block", () => {
  it("answers MediaPipe's usage-logging calls locally and passes every other fetch through", async () => {
    const { blockMediaPipeTelemetry } = await import("./mediapipe");
    const realFetch = vi.fn(async () => new Response("real"));
    vi.stubGlobal("window", { fetch: realFetch });
    try {
      blockMediaPipeTelemetry();
      const w = globalThis.window as unknown as { fetch: typeof fetch };
      const logged = await w.fetch("https://odml.pa.googleapis.com/v1/log", { method: "POST", body: "x" });
      expect(logged.status).toBe(204);
      expect(realFetch).not.toHaveBeenCalled();
      expect(await (await w.fetch("https://storage.googleapis.com/model.task")).text()).toBe("real");
      expect(realFetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
