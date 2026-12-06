// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

function move(x: number, y: number) {
  const e = new Event("pointermove", { bubbles: true });
  Object.assign(e, { pointerType: "mouse", clientX: x, clientY: y });
  document.dispatchEvent(e);
}

// The real library is never loaded here; each test fakes what it does.
vi.mock("@fingerprintjs/botd", () => ({ load: () => Promise.reject(new Error("not loaded")) }));
afterEach(() => vi.doUnmock("@fingerprintjs/botd"));

describe("passive layer end to end (collector → passive.js → /signals features)", () => {
  it("mouse moves give a numeric rate; the opened camera's label drives virtual_camera; reset clears events", async () => {
    vi.resetModules();
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const p = await import("./index");
    p.startPassive();
    for (let i = 0; i < 60; i++) {
      now = i * 16;
      move(100 + i * 3, 200 + i);
    }
    const f = p.passiveFeatures();
    expect(typeof f.mouse_event_rate).toBe("number");
    expect(f.mouse_event_rate!).toBeGreaterThan(30);
    expect(f.virtual_camera).toBeNull(); // no camera opened yet: unknown, not "no"

    p.setCameraLabel("OBS Virtual Camera");
    expect(p.passiveFeatures().virtual_camera).toBe(true);
    p.setCameraLabel("FaceTime HD Camera");
    expect(p.passiveFeatures().virtual_camera).toBe(false);

    p.resetPassive();
    expect(p.passiveFeatures().mouse_event_rate).toBeNull();
    vi.restoreAllMocks();
  });
});

describe("BotD verdict → botd_bot (end to end, background load)", () => {
  async function botdBotWith(load: () => Promise<unknown>) {
    vi.resetModules();
    vi.doMock("@fingerprintjs/botd", () => ({ load }));
    const p = await import("./index");
    const c = p.startPassive();
    expect(p.passiveFeatures().botd_bot).toBeNull(); // still loading: unknown
    await c.botdDone;
    const v = p.passiveFeatures().botd_bot;
    c.stop();
    return v;
  }

  it("bot → true", async () => {
    expect(await botdBotWith(async () => ({ detect: () => ({ bot: true, botKind: "headless_chrome" }) }))).toBe(true);
  });

  it("notbot → false", async () => {
    expect(await botdBotWith(async () => ({ detect: () => ({ bot: false }) }))).toBe(false);
  });

  it("load failure → null (unknown, never bot)", async () => {
    expect(await botdBotWith(() => Promise.reject(new Error("chunk failed to load")))).toBeNull();
  });

  it("detect throwing → null (unknown, never bot)", async () => {
    expect(
      await botdBotWith(async () => ({
        detect: () => {
          throw new Error("BotDetector.detect failed");
        },
      })),
    ).toBeNull();
  });
});
