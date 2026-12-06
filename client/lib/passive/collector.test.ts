// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fieldOf, PassiveCollector, runBotd } from "./collector";
import { toPassiveFeatures } from "./index";
import { extractPassiveFeatures } from "@/lib/features/passive.js";

// No real BotD in unit tests: each test decides what the library does.
const botdLib = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@fingerprintjs/botd", () => botdLib);
beforeEach(() => {
  botdLib.load.mockReset().mockImplementation(() => Promise.reject(new Error("not loaded")));
});

let c: PassiveCollector | null = null;
afterEach(() => c?.stop());

function fire(type: string, init: Record<string, unknown>, target: EventTarget = document) {
  const e = new Event(type, { bubbles: true });
  Object.assign(e, init);
  target.dispatchEvent(e);
}

describe("PassiveCollector", () => {
  it("records pointer, key and input events in the contract's raw shapes", () => {
    let now = 0;
    c = new PassiveCollector(() => now);
    c.start();
    const input = document.createElement("input");
    input.setAttribute("data-testid", "ref-input");
    document.body.append(input);

    fire("pointermove", { pointerType: "mouse", clientX: 10, clientY: 20 });
    now = 16;
    fire("pointerdown", { pointerType: "touch", clientX: 11, clientY: 21 });
    fire("keydown", {}, input);
    input.value = "ab";
    fire("input", { inputType: "insertText" }, input);

    expect(c.raw.pointer).toEqual([
      { t: 0, x: 10, y: 20, type: "mouse", event: "move" },
      { t: 16, x: 11, y: 21, type: "touch", event: "down" },
    ]);
    expect(c.raw.keys).toEqual([{ t: 16, event: "down", field: "ref-input" }]);
    expect(c.raw.inputs).toEqual([{ t: 16, field: "ref-input", inputType: "insertText", length: 2 }]);
  });

  it("stop() removes the listeners", () => {
    c = new PassiveCollector(() => 0);
    c.start();
    c.stop();
    fire("pointermove", { pointerType: "mouse", clientX: 1, clientY: 1 });
    expect(c.raw.pointer).toHaveLength(0);
  });

  it("skips pointer events while the pointer lock is held, so locked clicks can't count as teleports", () => {
    let locked: Element | null = null;
    Object.defineProperty(document, "pointerLockElement", { get: () => locked, configurable: true });
    try {
      let now = 0;
      c = new PassiveCollector(() => now);
      c.start();
      // Before the lock: a normal path to a click.
      for (let i = 0; i < 4; i++) fire("pointermove", { pointerType: "mouse", clientX: 10 + i, clientY: 10 });
      fire("pointerdown", { pointerType: "mouse", clientX: 13, clientY: 10 });
      locked = document.createElement("div");
      // During the lock, seconds later (past the 3 s path window): repeated clicks at the frozen
      // position with no fresh path. Recorded, they would all count as teleports; none are recorded.
      now = 5000;
      for (let i = 0; i < 5; i++) {
        fire("pointerdown", { pointerType: "mouse", clientX: 13, clientY: 10 });
        fire("pointerup", { pointerType: "mouse", clientX: 13, clientY: 10 });
      }
      expect(c.raw.pointer).toHaveLength(5);
      locked = null;
      now = 6000;
      // After the lock: recorded again.
      for (let i = 0; i < 4; i++) fire("pointermove", { pointerType: "mouse", clientX: 20 + i, clientY: 10 });
      fire("pointerdown", { pointerType: "mouse", clientX: 23, clientY: 10 });
      expect(c.raw.pointer.filter((p) => p.event === "down")).toHaveLength(2);
      expect(c.raw.pointer.every((p) => p.t !== 5000)).toBe(true);
      expect(toPassiveFeatures(extractPassiveFeatures(c.raw) as Record<string, unknown>).teleport_ratio).toBe(0);
    } finally {
      delete (document as unknown as Record<string, unknown>).pointerLockElement;
    }
  });

  it("a document without pointerLockElement (old browsers, jsdom) counts as not locked", () => {
    expect("pointerLockElement" in document).toBe(false);
    c = new PassiveCollector(() => 0);
    c.start();
    fire("pointerdown", { pointerType: "mouse", clientX: 1, clientY: 1 });
    expect(c.raw.pointer).toHaveLength(1);
  });

  it("fieldOf prefers data-testid, then name, then id", () => {
    const el = document.createElement("input");
    el.id = "i";
    expect(fieldOf(el)).toBe("i");
    el.name = "n";
    expect(fieldOf(el)).toBe("n");
    el.setAttribute("data-testid", "t");
    expect(fieldOf(el)).toBe("t");
    expect(fieldOf(null)).toBeUndefined();
  });
});

describe("PassiveCollector env and reset", () => {
  it("passes webdriver through, keeps only the opened camera's label, reset() clears events not env", () => {
    Object.defineProperty(navigator, "webdriver", { value: true, configurable: true });
    c = new PassiveCollector(() => 0);
    expect(c.raw.env.webdriver).toBe(true);
    c.setCameraLabel("OBS Virtual Camera");
    expect(c.raw.env.camera_labels).toEqual(["OBS Virtual Camera"]);
    c.setCameraLabel(undefined);
    expect(c.raw.env.camera_labels).toEqual([]);
    c.start();
    fire("pointermove", { pointerType: "mouse", clientX: 1, clientY: 1 });
    c.reset();
    expect(c.raw.pointer).toEqual([]);
    expect(c.raw.env.webdriver).toBe(true);
    Object.defineProperty(navigator, "webdriver", { value: false, configurable: true });
  });
});

describe("BotD in the background", () => {
  it("loads BotD with monitoring off (no call to the FingerprintJS CDN) and returns its bot flag", async () => {
    botdLib.load.mockResolvedValue({ detect: () => ({ bot: true, botKind: "selenium" }) });
    await expect(runBotd()).resolves.toBe(true);
    expect(botdLib.load).toHaveBeenCalledWith({ monitoring: false });
  });

  it("start() does not wait for BotD; the verdict lands later, and BotD runs once", async () => {
    let finish: (bot: boolean) => void = () => {};
    const runner = vi.fn(() => new Promise<unknown>((r) => (finish = r)));
    c = new PassiveCollector(() => 0, runner);
    c.start();
    expect(c.raw.env.botd).toBeUndefined();
    fire("pointermove", { pointerType: "mouse", clientX: 1, clientY: 1 });
    expect(c.raw.pointer).toHaveLength(1); // listening already
    c.stop();
    c.start();
    await Promise.resolve();
    finish(false);
    await c.botdDone;
    expect(c.raw.env.botd).toBe("notbot");
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it("a runner that throws synchronously or returns a non-boolean leaves the verdict unknown", async () => {
    c = new PassiveCollector(() => 0, () => { throw new Error("boom"); });
    c.start();
    await c.botdDone;
    expect(c.raw.env.botd).toBeUndefined();
    c.stop();
    c = new PassiveCollector(() => 0, async () => "maybe");
    c.start();
    await c.botdDone;
    expect(c.raw.env.botd).toBeUndefined();
  });

  it("reset() keeps the verdict (it is part of the environment)", async () => {
    c = new PassiveCollector(() => 0, async () => true);
    c.start();
    await c.botdDone;
    c.reset();
    expect(c.raw.env.botd).toBe("bot");
  });
});

describe("passiveFeatures before the collector starts", () => {
  it("is all nulls (unknown), never a guess", async () => {
    vi.resetModules();
    const { passiveFeatures } = await import("./index");
    expect(Object.values(passiveFeatures()).every((v) => v === null)).toBe(true);
  });
});

describe("toPassiveFeatures", () => {
  it("keeps exactly the 8 contract keys; non-finite or missing become null", () => {
    const f = toPassiveFeatures({ mouse_event_rate: 60, teleport_ratio: NaN, webdriver: true, extra: 1 });
    expect(Object.keys(f).sort()).toEqual(
      ["botd_bot", "input_mismatch", "mouse_event_rate", "software_renderer", "teleport_ratio", "text_without_keys", "virtual_camera", "webdriver"],
    );
    expect(f).toMatchObject({ mouse_event_rate: 60, teleport_ratio: null, webdriver: true, botd_bot: null });
  });
});
