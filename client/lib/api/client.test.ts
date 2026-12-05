import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// API_URL is read when the module loads: stub the env first, then import a fresh copy.
async function load(env: { url?: string; nodeEnv?: string }) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", env.url ?? "");
  vi.stubEnv("NODE_ENV", env.nodeEnv ?? "development");
  return import("./client");
}

const body = { trigger: "login", risk: "low", device: "phone" } as const;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("createSession without a server URL", () => {
  it("development: returns a mock with the device's plan and no seed", async () => {
    const { createSession } = await load({});
    const s = await createSession(body);
    expect(s.plan.map((p) => p.test)).toEqual(["pursuit", "light_move"]);
    expect(s.plan[0].params).toEqual({ duration_ms: 10000 });
    // Mock traps carry the canary only inside their text, never as a separate field (contracts §5).
    expect(s.traps.every((t) => !("canary" in t))).toBe(true);
  });

  it("laptop gets pursuit, hand over face and mirror hand", async () => {
    const { createSession } = await load({});
    const s = await createSession({ ...body, device: "laptop" });
    expect(s.plan.map((p) => p.test)).toEqual(["pursuit", "hand_over_face", "mirror_hand"]);
  });

  it("production: fails loudly instead of faking the server", async () => {
    const { createSession } = await load({ nodeEnv: "production" });
    await expect(createSession(body)).rejects.toThrow("NEXT_PUBLIC_API_BASE_URL");
  });
});

// Node's own AbortSignal.timeout runs on an internal timer that fake timers can't advance, so timing
// tests take the Safari < 16 fallback (a plain setTimeout), and the native path is checked with a spy.
const withoutNativeTimeout = () => vi.stubGlobal("AbortSignal", Object.assign(function () {}, { timeout: undefined }));

describe("timeoutSignal", () => {
  afterEach(() => vi.useRealTimers());

  it("uses AbortSignal.timeout when the browser has it", async () => {
    const native = vi.spyOn(AbortSignal, "timeout");
    const { timeoutSignal, REQUEST_TIMEOUT_MS } = await load({});
    expect(timeoutSignal(REQUEST_TIMEOUT_MS)).toBeInstanceOf(AbortSignal);
    expect(native).toHaveBeenCalledWith(8000);
  });

  it("fallback for Safari < 16: aborts after exactly REQUEST_TIMEOUT_MS", async () => {
    vi.useFakeTimers();
    withoutNativeTimeout();
    const { timeoutSignal, REQUEST_TIMEOUT_MS } = await load({});
    const signal = timeoutSignal(REQUEST_TIMEOUT_MS);
    expect(REQUEST_TIMEOUT_MS).toBe(8000);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
  });
});

describe("createSession with a server URL", () => {
  const session = { session_id: "s1", nonce: "n1", plan: [{ test: "pursuit", params: { duration_ms: 10000 } }], traps: [] };

  it("POSTs the body to /sessions (trailing slash trimmed) with a timeout signal", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(session), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const { createSession, REQUEST_TIMEOUT_MS } = await load({ url: "https://api.example.test/" });
    await expect(createSession(body)).resolves.toEqual(session);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.example.test/sessions");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual(body);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(REQUEST_TIMEOUT_MS).toBe(8000);
  });

  it("throws on a non-2xx answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("gone", { status: 503 })));
    const { createSession } = await load({ url: "https://api.example.test" });
    await expect(createSession(body)).rejects.toThrow("503");
  });

  it("rejects when the server stalls, after the timeout and not before", async () => {
    vi.useFakeTimers();
    withoutNativeTimeout();
    // A fetch that never answers on its own, only when its signal aborts.
    const stalled = (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    vi.stubGlobal("fetch", vi.fn(stalled));
    const { createSession, REQUEST_TIMEOUT_MS } = await load({ url: "https://api.example.test" });
    let settled = false;
    const result = createSession(body).finally(() => (settled = true));
    result.catch(() => {});
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).rejects.toThrow();
    vi.useRealTimers();
  });

  it("throws when the network fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("timed out", "TimeoutError")));
    const { createSession } = await load({ url: "https://api.example.test" });
    await expect(createSession(body)).rejects.toThrow("timed out");
  });

  it("throws when the answer has no plan", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ session_id: "s1" }))));
    const { createSession } = await load({ url: "https://api.example.test" });
    await expect(createSession(body)).rejects.toThrow("no plan");
  });

  it("a plan of only unknown tests becomes an empty plan, not a crash", async () => {
    const unknownOnly = { ...session, plan: [{ test: "saccade_jump", params: {} }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(unknownOnly))));
    const { createSession } = await load({ url: "https://api.example.test" });
    await expect(createSession(body)).resolves.toMatchObject({ plan: [] });
  });

  it("drops plan items this client has no screen for", async () => {
    const withUnknown = { ...session, plan: [...session.plan, { test: "saccade_jump", params: {} }] };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(withUnknown))));
    const { createSession } = await load({ url: "https://api.example.test" });
    const s = await createSession(body);
    expect(s.plan.map((p) => p.test)).toEqual(["pursuit"]);
    expect(console.warn).toHaveBeenCalled();
  });
});
