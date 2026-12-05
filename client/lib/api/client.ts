import type { CreateSessionBody, Device, PlanItem, Session, TestId } from "./types";

// Name from the root .env.example. Next reads env files from client/, so set it in client/.env.local.
const API_URL = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "");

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
    });
    if (!res.ok) throw new Error(`POST /sessions failed: ${res.status}`);
    return res.json();
  }
  if (process.env.NODE_ENV === "production") throw new Error("NEXT_PUBLIC_API_BASE_URL is not set");
  console.warn("NEXT_PUBLIC_API_BASE_URL is not set: using a mock session");
  return mockSession(body.device);
}

// Same split as server/plans.py DEVICE_TESTS (contracts §1 `device`).
const DEVICE_TESTS: Record<Device | "any", TestId[]> = {
  phone: ["pursuit", "light_move"],
  laptop: ["pursuit", "hand_over_face", "mirror_hand"],
  any: ["pursuit", "light_move", "hand_over_face", "mirror_hand"],
};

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
