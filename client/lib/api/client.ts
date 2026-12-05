import type { CreateSessionBody, Device, PlanItem, Session, TestId } from "./types";

// Name from the root .env.example. Next reads env files from client/, so set it in client/.env.local.
const API_URL = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "");

// Same split as server/plans.py DEVICE_TESTS (contracts §1 `device`); `any` doubles as the list of known tests.
const DEVICE_TESTS: Record<Device | "any", TestId[]> = {
  phone: ["pursuit", "light_move"],
  laptop: ["pursuit", "hand_over_face", "mirror_hand"],
  any: ["pursuit", "light_move", "hand_over_face", "mirror_hand"],
};
const KNOWN_TESTS: ReadonlySet<string> = new Set(DEVICE_TESTS.any);

/** A stalled connection (hall hotspot) must end in the error screen, not an endless "Preparing…". */
export const REQUEST_TIMEOUT_MS = 8000;

/** AbortSignal.timeout needs Safari 16+; older iPhones get the same behaviour from a controller. */
export function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException("The request timed out", "TimeoutError")), ms);
  return controller.signal;
}

/**
 * POST /sessions. In development, falls back to a local mock while NEXT_PUBLIC_API_BASE_URL is unset;
 * a production build without it fails loudly instead of quietly faking the server.
 */
export async function createSession(body: CreateSessionBody): Promise<Session> {
  if (API_URL) {
    const res = await fetch(`${API_URL}/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: timeoutSignal(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`POST /sessions failed: ${res.status}`);
    return knownTestsOnly(await res.json());
  }
  if (process.env.NODE_ENV === "production") throw new Error("NEXT_PUBLIC_API_BASE_URL is not set");
  console.warn("NEXT_PUBLIC_API_BASE_URL is not set: using a mock session");
  return mockSession(body.device);
}

/** Drops plan items this client has no screen for, so a newer server can't crash the page. */
function knownTestsOnly(s: Session): Session {
  if (!s || !Array.isArray(s.plan)) throw new Error("POST /sessions: response has no plan");
  const plan = s.plan.filter((p) => KNOWN_TESTS.has(p?.test));
  if (plan.length < s.plan.length) console.warn("POST /sessions: skipped unknown tests in the plan");
  return { ...s, plan };
}


// Mock only: the real server picks the plan and every random parameter.
function mockSession(device: Device | undefined): Session {
  const rand = (min: number, max: number) => Math.floor(min + Math.random() * (max - min + 1));
  const steps: Record<TestId, PlanItem> = {
    pursuit: { test: "pursuit", params: { duration_ms: 10000 } },
    light_move: {
      test: "light_move",
      params: { schedule: [{ t: 0, hue: 200 }, { t: 1500, hue: 140 }, { t: 3000, hue: 260 }] },
    },
    hand_over_face: { test: "hand_over_face", params: { commands: ["cover_left_eye_right_hand", "touch_nose"] } },
    mirror_hand: { test: "mirror_hand", params: { angle_deg: rand(30, 60) } },
  };

  return {
    session_id: crypto.randomUUID(),
    nonce: crypto.randomUUID(),
    plan: DEVICE_TESTS[device ?? "any"].map((t) => steps[t]),
    traps: [],
  };
}
