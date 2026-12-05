import type { Device, TestId } from "./types";

// Same split as server/plans.py DEVICE_TESTS (contracts §1 `device`); `any` doubles as the list of known tests.
export const DEVICE_TESTS: Record<Device | "any", TestId[]> = {
  phone: ["pursuit", "light_move"],
  laptop: ["pursuit", "hand_over_face", "mirror_hand"],
  any: ["pursuit", "light_move", "hand_over_face", "mirror_hand"],
};

export const KNOWN_TESTS: ReadonlySet<string> = new Set(DEVICE_TESTS.any);

export function isTestId(v: unknown): v is TestId {
  return typeof v === "string" && KNOWN_TESTS.has(v);
}
