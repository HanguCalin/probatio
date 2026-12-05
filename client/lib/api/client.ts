import { mock, openMockPursuit } from "./mock";
import { KNOWN_TESTS } from "./plans";
import type {
  CreateSessionBody,
  FinishResponse,
  LeaderboardEntry,
  PassiveFeatures,
  PasskeyVerifyResponse,
  Session,
  SessionStatus,
  StageSession,
  TestFeatures,
  TestId,
  TrapFields,
} from "./types";

// Names from the root .env.example. Next reads env files from client/, so set them in client/.env.local.
const API_URL = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "");
// The WebSocket base; derived from the API URL when not set (http → ws, https → wss).
const WS_URL = (process.env.NEXT_PUBLIC_WS_BASE_URL || API_URL?.replace(/^http/, "ws"))?.replace(/\/+$/, "");

/** A stalled connection (hall hotspot) must end in the error screen, not an endless "Preparing…". */
export const REQUEST_TIMEOUT_MS = 8000;

/** AbortSignal.timeout needs Safari 16+; older iPhones get the same behaviour from a controller. */
export function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException("The request timed out", "TimeoutError")), ms);
  return controller.signal;
}

/** A non-2xx answer. `410` = session expired, `409` = already posted / session finished (contracts §1). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    readonly detail?: unknown,
  ) {
    super(`${path} failed: ${status}`);
    this.name = "ApiError";
  }
  get expired() {
    return this.status === 410;
  }
  get conflict() {
    return this.status === 409;
  }
}

/**
 * True while the dev mock stands in for the server (development without NEXT_PUBLIC_API_BASE_URL).
 * A production build without the URL throws instead of quietly faking the server.
 */
export function isMock(): boolean {
  if (API_URL) return false;
  if (process.env.NODE_ENV === "production") throw new Error("NEXT_PUBLIC_API_BASE_URL is not set");
  return true;
}

let warned = false;
function mockMode(): boolean {
  const m = isMock();
  if (m && !warned) {
    warned = true;
    console.warn("NEXT_PUBLIC_API_BASE_URL is not set: using the mock server");
  }
  return m;
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: timeoutSignal(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    let detail: unknown;
    try {
      detail = (await res.json())?.detail;
    } catch {
      // no JSON body
    }
    throw new ApiError(res.status, path, detail);
  }
  return (await res.json()) as T;
}

/** A sleeping server (Render free) can take ~1 min to answer its first request. */
export const WARM_UP_TIMEOUT_MS = 70_000;
let warming: Promise<void> | null = null;

/**
 * GET /health once per page load, to wake the server (and its database) before the first real request.
 * Resolves when the server answers or the wait is over; never rejects. No-op in mock mode.
 */
export function warmUp(): Promise<void> {
  if (!API_URL) return Promise.resolve();
  // Only a successful wake is remembered: after a failure, "Try again" warms up again.
  warming ??= fetch(`${API_URL}/health`, { signal: timeoutSignal(WARM_UP_TIMEOUT_MS) }).then(
    () => undefined,
    () => {
      warming = null;
    },
  );
  return warming;
}

type SessionRef = Pick<Session, "session_id" | "nonce">;
const sid = (s: SessionRef) => `/sessions/${encodeURIComponent(s.session_id)}`;

/** POST /sessions. Drops plan items this client has no screen for. */
export async function createSession(body: CreateSessionBody): Promise<Session> {
  if (mockMode()) return mock.createSession(body);
  const s = await call<Session>("POST", "/sessions", body).catch((err) => {
    throw err instanceof ApiError ? new Error(`POST /sessions failed: ${err.status}`) : err;
  });
  return knownTestsOnly(s);
}

/** So a newer server can't crash the page. */
function knownTestsOnly(s: Session): Session {
  if (!s || !Array.isArray(s.plan)) throw new Error("session response has no plan");
  const plan = s.plan.filter((p) => KNOWN_TESTS.has(p?.test));
  if (plan.length < s.plan.length) console.warn("skipped unknown tests in the plan");
  return { ...s, plan, traps: Array.isArray(s.traps) ? s.traps : [] };
}

export type JoinResult = { kind: "open"; session: Session } | { kind: "finished" } | { kind: "expired" };

/**
 * The bank phone side (contracts §6 step 4): load an existing session from `/play?session=&nonce=`.
 * GET /sessions/{id} carries its plan and traps while it is open. Throws on 403/404 or an open
 * session without a plan (a server older than the join change).
 */
export async function joinSession(ref: SessionRef): Promise<JoinResult> {
  const st = await getSessionStatus(ref);
  if (st.status === "finished" || st.status === "expired") return { kind: st.status };
  if (!Array.isArray(st.plan)) throw new Error(`GET /sessions/{id}: status "${st.status}" without a plan`);
  return {
    kind: "open",
    session: knownTestsOnly({ session_id: ref.session_id, nonce: ref.nonce, plan: st.plan, traps: st.traps ?? [] }),
  };
}

/** GET /sessions/{id}?nonce= (the bank laptop polls this). Never 410: expiry is in `status`. */
export async function getSessionStatus(s: SessionRef): Promise<SessionStatus> {
  if (mockMode()) return mock.status(s);
  return call("GET", `${sid(s)}?nonce=${encodeURIComponent(s.nonce)}`);
}

/**
 * POST /sessions/{id}/results. A `409` (posted twice, or session finished) resolves quietly: the
 * result is already on the server or can't change any more. `410` and the rest throw `ApiError`.
 */
export async function postResults(
  s: SessionRef,
  test: TestId,
  features: TestFeatures,
  client_duration_ms: number,
): Promise<void> {
  const body = { nonce: s.nonce, test, features, client_duration_ms: Number.isFinite(client_duration_ms) ? Math.max(0, Math.round(client_duration_ms)) : 0 };
  if (mockMode()) return mock.results(s, body);
  await ignoreConflict(call("POST", `${sid(s)}/results`, body));
}

/** POST /sessions/{id}/signals. Must come before the first /finish. `409` resolves quietly. */
export async function postSignals(s: SessionRef, passive: PassiveFeatures, trap_fields: TrapFields): Promise<void> {
  const body = { nonce: s.nonce, passive, trap_fields };
  if (mockMode()) return mock.signals(s, body);
  await ignoreConflict(call("POST", `${sid(s)}/signals`, body));
}

async function ignoreConflict(p: Promise<unknown>): Promise<void> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ApiError && err.conflict) return;
    throw err;
  }
}

/** POST /sessions/{id}/finish. Call it again after a passkey step-up to get the updated decision. */
export async function finishSession(s: SessionRef): Promise<FinishResponse> {
  if (mockMode()) return mock.finish(s);
  return call("POST", `${sid(s)}/finish`, { nonce: s.nonce });
}

export async function getLeaderboard(limit = 20): Promise<LeaderboardEntry[]> {
  if (mockMode()) return mock.leaderboard(limit);
  return call("GET", `/leaderboard?limit=${limit}`);
}

export async function getStage(limit = 200): Promise<{ sessions: StageSession[] }> {
  if (mockMode()) return mock.stage(limit);
  return call("GET", `/stage?limit=${limit}`);
}

export type PasskeyKind = "register" | "auth";

/** POST /passkeys/{kind}/options → WebAuthn options JSON (base64url fields; lib/passkey.ts decodes them). */
export async function passkeyOptions(kind: PasskeyKind, s: SessionRef): Promise<unknown> {
  if (mockMode()) return mock.passkeyOptions(kind);
  return call("POST", `/passkeys/${kind}/options`, { session_id: s.session_id, nonce: s.nonce });
}

/** POST /passkeys/{kind}/verify with the credential as JSON (base64url fields). */
export async function passkeyVerify(kind: PasskeyKind, s: SessionRef, credential: unknown): Promise<PasskeyVerifyResponse> {
  if (mockMode()) return mock.passkeyVerify(s, kind, credential);
  return call("POST", `/passkeys/${kind}/verify`, { session_id: s.session_id, nonce: s.nonce, credential });
}

/**
 * The pursuit stream's socket, as far as the test needs it: a real `WebSocket` (binaryType
 * "arraybuffer") or the dev mock, which follows contracts §3 byte for byte.
 */
export interface PursuitSocket {
  onmessage: ((ev: { data: ArrayBuffer | string }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  close(code?: number): void;
}

/** WS /sessions/{id}/pursuit?nonce= (contracts §3). Open it when the user starts: the stream starts on connect. */
export function openPursuit(s: SessionRef, durationMs: number): PursuitSocket {
  if (mockMode()) return openMockPursuit(s, durationMs);
  const ws = new WebSocket(`${WS_URL}${sid(s)}/pursuit?nonce=${encodeURIComponent(s.nonce)}`);
  ws.binaryType = "arraybuffer";
  return ws as unknown as PursuitSocket;
}
