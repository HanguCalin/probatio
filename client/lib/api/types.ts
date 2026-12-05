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
