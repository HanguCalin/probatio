// Shapes from contracts/README.md §1. Do not change without team agreement.

export type Trigger = "login" | "payment" | "agent";
export type Risk = "low" | "high";
export type Device = "phone" | "laptop";
export type Actor = "human" | "browser_use" | "smart_bot" | "replay";
export type TestId = "pursuit" | "light_move" | "hand_over_face" | "mirror_hand";

// The pursuit path seed stays on the server (contracts §3): only the duration reaches the client.
export type PlanItem =
  | { test: "pursuit"; params: { duration_ms: number } }
  | { test: "light_move"; params: { schedule: { t: number; hue: number }[] } }
  | { test: "hand_over_face"; params: { commands: string[] } }
  | { test: "mirror_hand"; params: { angle_deg: number } };

// The canary is only ever inside `text` / `label`, never a separate field (contracts §5).
export type Trap = {
  id: string;
  type: string;
  text?: string;
  label?: string;
  placement: ("faint_pixels" | "hidden_dom")[];
};

export type Session = {
  session_id: string;
  nonce: string;
  plan: PlanItem[];
  traps: Trap[];
};

export type CreateSessionBody = {
  trigger: Trigger;
  risk: Risk;
  /** The plan then holds only tests this device can run. Omitted: all four. */
  device?: Device;
  /** Leaderboard name, 1–24 characters. Omitted: the server assigns `Subject-XXXX`. */
  nickname?: string;
  credential_id?: string;
  /** Only honoured when the server runs with CALIBRATION_MODE=true. */
  actor?: Actor;
};

// ---- Everything below: contracts/README.md §1–§3 (v2). ----

export type Decision = "pass" | "step_up" | "escalate";
export type Family = "motor" | "physical" | "behaviour" | "env" | "trap";
export const FAMILIES: readonly Family[] = ["motor", "physical", "behaviour", "env", "trap"];

/** Plan params for one test, e.g. `PlanParams<"pursuit">` = `{ duration_ms: number }`. */
export type PlanParams<T extends TestId> = Extract<PlanItem, { test: T }>["params"];

/** A live test's features: numbers as JSON numbers, flags as JSON booleans (contracts §2). */
export type TestFeatures = Record<string, number | boolean>;

export type ResultsBody = { nonce: string; test: TestId; features: TestFeatures; client_duration_ms: number };

/** Passive features; `mouse_event_rate` / `teleport_ratio` are null on touch-only devices (contracts §2). */
export type PassiveFeatures = {
  mouse_event_rate: number | null;
  teleport_ratio: number | null;
  text_without_keys: boolean | null;
  input_mismatch: boolean | null;
  software_renderer: boolean | null;
  botd_bot: boolean | null;
  webdriver: boolean | null;
  virtual_camera: boolean | null;
};

/** Under a trap id: the tripped value; under a field data-testid: what was typed (contracts §1). */
export type TrapFields = Record<string, string | boolean>;

export type SignalsBody = { nonce: string; passive: PassiveFeatures; trap_fields: TrapFields };

export type FinishResponse = {
  humanness: number;
  decision: Decision;
  families: Record<Family, number>;
  reasons: string[];
};

export type SessionStatus = {
  status: "open" | "finished" | "expired";
  humanness?: number;
  decision?: Decision;
  /** Only while `status` is "open": the same plan and traps POST /sessions returned (bank phone join, contracts §6). */
  plan?: PlanItem[];
  traps?: Trap[];
};

export type LeaderboardEntry = { nickname: string; humanness: number; actor: Actor | null };

export type StageSession = {
  nickname: string;
  actor: Actor | null;
  humanness: number;
  decision: Decision;
  families: Record<Family, number>;
};

export type PasskeyVerifyResponse = { ok: boolean; credential_id: string };

/** Pursuit stream end message (contracts §3): sent once, after the last frame. */
export type PursuitEnd = { type: "end"; frames: number; path: { index: number; x: number; y: number }[] };
