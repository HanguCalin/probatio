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
    // Mock traps: contract placements only, canary only inside the copy (contracts §1, §5).
    expect(s.traps.length).toBeGreaterThan(0);
    for (const t of s.traps) {
      expect(Object.keys(t).sort()).toEqual(expect.arrayContaining(["id", "placement", "type"]));
      expect(Object.keys(t).every((k) => ["id", "type", "text", "label", "placement"].includes(k))).toBe(true);
      expect(t.placement.every((p) => p === "faint_pixels" || p === "hidden_dom")).toBe(true);
    }
    expect(s.traps.some((t) => /RX-[A-Z0-9]{4}/.test(t.text ?? ""))).toBe(true);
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

describe("session routes with a server URL", () => {
  const ref = { session_id: "a b", nonce: "n/1" };
  const ok = (v: unknown = { ok: true }) => vi.fn(async () => new Response(JSON.stringify(v)));

  it("each route hits the contract path with the contract body", async () => {
    const fetch = ok({});
    vi.stubGlobal("fetch", fetch);
    const c = await load({ url: "https://api.example.test" });
    await c.postResults(ref, "pursuit", { lag_ms: 180 }, 10000.4);
    await c.postSignals(ref, { webdriver: false } as never, { "ref-input": "x" });
    await c.finishSession(ref);
    await c.getSessionStatus(ref);
    await c.getLeaderboard();
    await c.getStage();
    await c.passkeyOptions("auth", ref);
    await c.passkeyVerify("register", ref, { id: "c" });
    const calls = (fetch.mock.calls as unknown as [string, RequestInit][]).map(([url, init]) => [url, init.method, init.body && JSON.parse(String(init.body))]);
    expect(calls).toEqual([
      ["https://api.example.test/sessions/a%20b/results", "POST", { nonce: "n/1", test: "pursuit", features: { lag_ms: 180 }, client_duration_ms: 10000 }],
      ["https://api.example.test/sessions/a%20b/signals", "POST", { nonce: "n/1", passive: { webdriver: false }, trap_fields: { "ref-input": "x" } }],
      ["https://api.example.test/sessions/a%20b/finish", "POST", { nonce: "n/1" }],
      ["https://api.example.test/sessions/a%20b?nonce=n%2F1", "GET", undefined],
      ["https://api.example.test/leaderboard?limit=20", "GET", undefined],
      ["https://api.example.test/stage?limit=200", "GET", undefined],
      ["https://api.example.test/passkeys/auth/options", "POST", { session_id: "a b", nonce: "n/1" }],
      ["https://api.example.test/passkeys/register/verify", "POST", { session_id: "a b", nonce: "n/1", credential: { id: "c" } }],
    ]);
  });

  it("409 on /results and /signals resolves quietly; 410 rejects with ApiError.expired", async () => {
    const c = await load({ url: "https://api.example.test" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "posted" }), { status: 409 })));
    await expect(c.postResults(ref, "pursuit", {}, 1)).resolves.toBeUndefined();
    await expect(c.postSignals(ref, {} as never, {})).resolves.toBeUndefined();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "expired" }), { status: 410 })));
    const err = await c.postResults(ref, "pursuit", {}, 1).catch((e) => e);
    expect(err).toBeInstanceOf(c.ApiError);
    expect(err.expired).toBe(true);
    expect(err.detail).toBe("expired");
    await expect(c.finishSession(ref)).rejects.toMatchObject({ status: 410 });
  });

  it("pursuit WebSocket: https → wss with the nonce, or NEXT_PUBLIC_WS_BASE_URL", async () => {
    const urls: string[] = [];
    vi.stubGlobal("WebSocket", class { binaryType = ""; constructor(u: string) { urls.push(u); } });
    let c = await load({ url: "https://api.example.test" });
    expect((c.openPursuit(ref, 10000) as unknown as { binaryType: string }).binaryType).toBe("arraybuffer");
    vi.stubEnv("NEXT_PUBLIC_WS_BASE_URL", "wss://ws.example.test/");
    vi.resetModules();
    c = await import("./client");
    c.openPursuit(ref, 10000);
    expect(urls).toEqual([
      "wss://api.example.test/sessions/a%20b/pursuit?nonce=n%2F1",
      "wss://ws.example.test/sessions/a%20b/pursuit?nonce=n%2F1",
    ]);
  });
});

describe("warmUp", () => {
  it("GETs /health once per page load and never rejects", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    const c = await load({ url: "https://api.example.test" });
    await expect(c.warmUp()).resolves.toBeUndefined();
    await c.warmUp();
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    vi.resetModules();
    await expect((await import("./client")).warmUp()).resolves.toBeUndefined();
    expect(fetch.mock.calls[0][0]).toBe("https://api.example.test/health");
  });
  it("a failed wake is not remembered: the next call tries again", async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error("asleep")).mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    const c = await load({ url: "https://api.example.test" });
    await c.warmUp();
    await c.warmUp();
    await c.warmUp();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("a non-finite duration is sent as 0, not null", async () => {
    const fetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    const c = await load({ url: "https://api.example.test" });
    await c.postResults({ session_id: "s", nonce: "n" }, "pursuit", {}, NaN);
    expect(JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body)).client_duration_ms).toBe(0);
  });
  it("mock mode: no request", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const c = await load({});
    await c.warmUp();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("joinSession (bank phone, contracts §6 step 4)", () => {
  const ref = { session_id: "b 1", nonce: "n/1" };
  const plan = [
    { test: "pursuit", params: { duration_ms: 10000 } },
    { test: "future_test", params: {} },
  ];
  const traps = [{ id: "ref_prefix", type: "reference_code", text: "x", placement: ["hidden_dom"] }];

  async function withServer(answer: unknown) {
    const fetch = vi.fn(async () => new Response(JSON.stringify(answer), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const c = await load({ url: "https://api.example.test" });
    return { c, fetch };
  }

  it("open: builds the session from GET /sessions/{id}, keeps the nonce, drops unknown tests", async () => {
    const { c, fetch } = await withServer({ status: "open", plan, traps });
    const r = await c.joinSession(ref);
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe("https://api.example.test/sessions/b%201?nonce=n%2F1");
    expect(r).toEqual({ kind: "open", session: { session_id: "b 1", nonce: "n/1", plan: [plan[0]], traps } });
  });

  it("open without traps: an empty trap list", async () => {
    const { c } = await withServer({ status: "open", plan: [plan[0]] });
    const r = await c.joinSession(ref);
    expect(r.kind === "open" && r.session.traps).toEqual([]);
  });

  it("finished and expired come back as such, without a session", async () => {
    expect(await (await withServer({ status: "finished", humanness: 0.9, decision: "pass" })).c.joinSession(ref)).toEqual({ kind: "finished" });
    expect(await (await withServer({ status: "expired" })).c.joinSession(ref)).toEqual({ kind: "expired" });
  });

  it("a wrong nonce or unknown session rejects with an ApiError carrying the status", async () => {
    for (const status of [403, 404]) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));
      const c = await load({ url: "https://api.example.test" });
      const err = await c.joinSession(ref).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(c.ApiError);
      expect((err as InstanceType<typeof c.ApiError>).status).toBe(status);
    }
  });

  it("an open session without a plan (server older than the join change) throws", async () => {
    const { c } = await withServer({ status: "open" });
    await expect(c.joinSession(ref)).rejects.toThrow(/without a plan/);
  });

  it("mock: an unknown session is made up as a phone session with plan and traps; finished hides them", async () => {
    const c = await load({});
    const r = await c.joinSession({ session_id: "from-qr", nonce: "nq" });
    expect(r.kind).toBe("open");
    if (r.kind !== "open") return;
    expect(r.session.plan.map((p) => p.test)).toEqual(["pursuit", "light_move"]);
    expect(r.session.traps.length).toBeGreaterThan(0);
    expect(r.session.nonce).toBe("nq");
    await c.postSignals(r.session, {} as never, {});
    await c.finishSession(r.session);
    vi.spyOn(console, "info").mockImplementation(() => {});
    const st = await c.getSessionStatus(r.session);
    expect(st.status).toBe("finished");
    expect(st.plan).toBeUndefined();
    expect(await c.joinSession(r.session)).toEqual({ kind: "finished" });
  });
});
