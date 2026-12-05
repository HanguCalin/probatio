import { describe, expect, it, vi } from "vitest";
import { mock, mockSchedule, openMockPursuit, setMockOnly } from "./mock";

describe("mock server", () => {
  it("?only= gives a plan with just that test", async () => {
    setMockOnly("mirror_hand");
    const s = await mock.createSession({ trigger: "login", risk: "low", device: "phone" });
    setMockOnly(null);
    expect(s.plan.map((p) => p.test)).toEqual(["mirror_hand"]);
  });

  it("light_move schedule follows the server's limits: ≥ 500 ms steps, no red, ≥ 60° jumps, 12 s", () => {
    for (let n = 0; n < 50; n++) {
      const sch = mockSchedule();
      expect(sch[0].t).toBe(0);
      expect(sch[sch.length - 1].t).toBeLessThan(12000);
      expect(sch[sch.length - 1].t).toBeGreaterThanOrEqual(10500);
      sch.forEach(({ hue }) => expect(hue >= 330 || hue < 30).toBe(false));
      sch.slice(1).forEach((x, i) => {
        expect(x.t - sch[i].t).toBeGreaterThanOrEqual(500);
        const d = Math.abs(x.hue - sch[i].hue);
        expect(Math.min(d, 360 - d)).toBeGreaterThanOrEqual(60);
      });
    }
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
    const s = await mock.createSession({ trigger: "login", risk: "low" });
    vi.useFakeTimers();
    const sock = openMockPursuit(s, 200); // 6 frames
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
    const s = await mock.createSession({ trigger: "login", risk: "low" });
    vi.useFakeTimers();
    const sock = openMockPursuit(s, 10000);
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

describe("mock pursuit: one stream per session (§3)", () => {
  it("a second connection, or an unknown session, closes 1008 with no frames", async () => {
    const s = await mock.createSession({ trigger: "login", risk: "low" });
    vi.useFakeTimers();
    openMockPursuit(s, 10000).close();
    for (const ref of [s, { session_id: "nope" }]) {
      const sock = openMockPursuit(ref, 10000);
      let n = 0;
      let code = -1;
      sock.onmessage = () => n++;
      sock.onclose = (e) => (code = e.code);
      await vi.advanceTimersByTimeAsync(500);
      expect(n).toBe(0);
      expect(code).toBe(1008);
    }
    vi.useRealTimers();
  });
});

describe("mock passkey sign-in", () => {
  const clean = { mouse_event_rate: 0, teleport_ratio: 0, text_without_keys: false, input_mismatch: false, software_renderer: true, botd_bot: false, webdriver: false, virtual_camera: false };
  async function complete(trap_fields: Record<string, string | boolean> = {}) {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const s = await mock.createSession({ trigger: "login", risk: "low", device: "phone" });
    for (const p of s.plan) await mock.results(s, { nonce: s.nonce, test: p.test, features: { a: 1 }, client_duration_ms: 1 });
    await mock.signals(s, { nonce: s.nonce, passive: clean, trap_fields });
    return s;
  }

  it("a low score on a complete session: step_up, then pass after a sign-in with an earlier passkey", async () => {
    const s = await complete(); // no mouse path + software renderer → humanness < 0.7
    expect((await mock.finish(s)).decision).toBe("step_up");
    await mock.passkeyVerify(s, "auth", { id: "old" });
    expect((await mock.finish(s)).decision).toBe("pass");
  });

  it("a passkey registered in the same session doesn't count (server rule)", async () => {
    const s = await complete();
    await mock.passkeyVerify(s, "register", { id: "new" });
    await mock.passkeyVerify(s, "auth", { id: "new" });
    expect((await mock.finish(s)).decision).toBe("step_up");
  });

  it("a sign-in never hides a skipped test or a tripped trap", async () => {
    const skipped = await mock.createSession({ trigger: "login", risk: "low", device: "phone" });
    await mock.passkeyVerify(skipped, "auth", { id: "old" });
    expect((await mock.finish(skipped)).decision).toBe("step_up");
    const trapped = await complete({ ghost_confirm_ref: "x" });
    await mock.passkeyVerify(trapped, "auth", { id: "old" });
    expect((await mock.finish(trapped)).decision).toBe("step_up");
  });
});
