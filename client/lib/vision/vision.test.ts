import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boxOf, coverage, inBox, intersectionArea } from "./geometry";
import { TASKS_VISION_VERSION, WASM_BASE, withTimeout } from "./mediapipe";

// The real package needs WASM: a fake that records the options and fails on demand.
const mp = vi.hoisted(() => ({
  gpuFails: false,
  forVisionTasks: vi.fn(async () => ({ fileset: true })),
  createFromOptions: vi.fn(async (_fs: unknown, opts: { baseOptions: { delegate: string } }) => {
    if (opts.baseOptions.delegate === "GPU" && mp.gpuFails) throw new Error("no GPU");
    return { delegate: opts.baseOptions.delegate };
  }),
}));
vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: mp.forVisionTasks },
  FaceDetector: { createFromOptions: mp.createFromOptions },
}));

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

describe("loadFaceDetector", () => {
  type Opts = { runningMode: string; minDetectionConfidence: number; baseOptions: { delegate: string; modelAssetBuffer: Uint8Array } };

  /** A fresh module (the GPU check is cached per module) on a fake WebGL2 renderer; null = no `document`. */
  async function load(renderer: string | null, gpuFails = false) {
    vi.resetModules();
    mp.gpuFails = gpuFails;
    mp.createFromOptions.mockClear();
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]).buffer));
    vi.stubGlobal("fetch", fetchMock);
    if (renderer !== null) {
      const gl = {
        RENDERER: 1,
        getExtension: (name: string) =>
          name === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 2 } : { loseContext: () => {} },
        getParameter: () => renderer,
      };
      vi.stubGlobal("document", { createElement: () => ({ getContext: () => gl }) });
    }
    const m = await import("./mediapipe");
    const loaded = await m.loadFaceDetector();
    const calls = mp.createFromOptions.mock.calls.map((c) => c[1] as unknown as Opts);
    return { m, loaded, calls, fetchMock };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses the GPU on real graphics hardware, with the BlazeFace model in VIDEO mode", async () => {
    const { m, loaded, calls, fetchMock } = await load("ANGLE (Apple, Apple M2, OpenGL 4.1)");
    expect(loaded.delegate).toBe("GPU");
    expect(fetchMock).toHaveBeenCalledWith(m.MODEL_URLS.faceDetector);
    expect(mp.forVisionTasks).toHaveBeenCalledWith(m.WASM_BASE);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ runningMode: "VIDEO", minDetectionConfidence: 0.5, baseOptions: { delegate: "GPU" } });
    expect(Array.from(calls[0].baseOptions.modelAssetBuffer)).toEqual([1, 2, 3]);
  });

  it("falls back to the CPU when GPU creation fails, without downloading the model again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { loaded, calls, fetchMock } = await load("Mali-G57", true);
    expect(loaded.delegate).toBe("CPU");
    expect(calls.map((c) => c.baseOptions.delegate)).toEqual(["GPU", "CPU"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("goes straight to the CPU on a software renderer or without WebGL", async () => {
    for (const renderer of ["Google SwiftShader", null]) {
      const { loaded, calls } = await load(renderer);
      expect(loaded.delegate).toBe("CPU");
      expect(calls.map((c) => c.baseOptions.delegate)).toEqual(["CPU"]);
    }
  });

  it("makeCpu builds a CPU detector from the same model bytes (no second download)", async () => {
    const { loaded, calls, fetchMock } = await load("ANGLE (Apple, Apple M2, OpenGL 4.1)");
    const cpu = (await loaded.makeCpu()) as unknown as { delegate: string };
    expect(cpu.delegate).toBe("CPU");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mp.createFromOptions.mock.calls.at(-1)?.[1]).toMatchObject({ baseOptions: { delegate: "CPU" } });
    expect(calls).toHaveLength(1);
  });

  it("rejects when the model download fails", async () => {
    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
    const m = await import("./mediapipe");
    await expect(m.loadFaceDetector()).rejects.toThrow(/model download failed: 503/);
  });
});
