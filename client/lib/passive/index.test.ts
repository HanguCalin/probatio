// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

function move(x: number, y: number) {
  const e = new Event("pointermove", { bubbles: true });
  Object.assign(e, { pointerType: "mouse", clientX: x, clientY: y });
  document.dispatchEvent(e);
}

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
