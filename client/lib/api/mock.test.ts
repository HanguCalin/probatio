import { describe, expect, it, vi } from "vitest";
import { mock, openMockPursuit, setMockOnly } from "./mock";

describe("mock server", () => {
  it("?only= gives a plan with just that test", async () => {
    setMockOnly("mirror_hand");
    const s = await mock.createSession({ trigger: "login", risk: "low", device: "phone" });
    setMockOnly(null);
    expect(s.plan.map((p) => p.test)).toEqual(["mirror_hand"]);
  });

  it("light_move schedule never changes colour more than 3 times a second", async () => {
    const s = await mock.createSession({ trigger: "login", risk: "low" });
    const lm = s.plan.find((p) => p.test === "light_move")!;
    const ts = (lm.params as { schedule: { t: number }[] }).schedule.map((x) => x.t);
    ts.slice(1).forEach((t, i) => expect(t - ts[i]).toBeGreaterThanOrEqual(334));
  });

  it("finish: all tests posted → pass; skipped tests → step_up with a reason; webdriver → escalate", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const passive = { mouse_event_rate: 60, teleport_ratio: 0, text_without_keys: false, input_mismatch: false, software_renderer: false, botd_bot: false, webdriver: false, virtual_camera: false };
    const s = await mock.createSession({ trigger: "login", risk: "low", device: "phone" });
    for (const p of s.plan) await mock.results(s, { nonce: s.nonce, test: p.test, features: { a: 1 }, client_duration_ms: 1 });
    await mock.signals(s, { nonce: s.nonce, passive, trap_fields: {} });
    expect((await mock.finish(s)).decision).toBe("pass");

    const s2 = await mock.createSession({ trigger: "login", risk: "low", device: "phone" });
    const r2 = await mock.finish(s2);
    expect(r2.decision).toBe("step_up");
    expect(r2.reasons.join(" ")).toMatch(/skipped/);
    expect(await mock.status(s2)).toMatchObject({ status: "finished", decision: "step_up" });

    const s3 = await mock.createSession({ trigger: "login", risk: "low", device: "phone" });
    await mock.signals(s3, { nonce: s3.nonce, passive: { ...passive, webdriver: true }, trap_fields: {} });
    expect((await mock.finish(s3)).decision).toBe("escalate");
  });
});

describe("mock pursuit stream", () => {
  it("sends N binary frames, then the end message with the path, then closes 1000", async () => {
    vi.useFakeTimers();
    const sock = openMockPursuit(200); // 6 frames
    const got: (ArrayBuffer | string)[] = [];
    let code = -1;
    sock.onmessage = (e) => got.push(e.data);
    sock.onclose = (e) => (code = e.code);
    await vi.advanceTimersByTimeAsync(2000);
    vi.useRealTimers();
    const bins = got.filter((m) => m instanceof ArrayBuffer) as ArrayBuffer[];
    expect(bins).toHaveLength(6);
    expect(bins.map((b) => new DataView(b).getUint32(0, true))).toEqual([0, 1, 2, 3, 4, 5]);
    const end = JSON.parse(got[got.length - 1] as string);
    expect(end).toMatchObject({ type: "end", frames: 6 });
    expect(end.path).toHaveLength(6);
    expect(code).toBe(1000);
  });

  it("close() before the end stops the frames and reports the code", async () => {
    vi.useFakeTimers();
    const sock = openMockPursuit(10000);
    let n = 0;
    let code = -1;
    sock.onmessage = () => n++;
    sock.onclose = (e) => (code = e.code);
    await vi.advanceTimersByTimeAsync(200);
    sock.close(1008);
    const before = n;
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    expect(n).toBe(before);
    expect(code).toBe(1008);
  });
});
