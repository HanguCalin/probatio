import type { Device, PlanParams, Session, TestFeatures, TestId } from "@/lib/api/types";

/** What a live test hands back. `features` must hold every contract feature of the test (contracts §2). */
export type TestResult = { features: TestFeatures; client_duration_ms: number };

/**
 * The slot every live test fills (components/tests/<test_id>/index.tsx, default export).
 * PlayFlow renders it below the gate sign and owns everything around it: posting /results,
 * moving to the next gate, the gate list.
 *
 * - `onComplete`: every feature computed (none null). PlayFlow posts /results, then moves on.
 * - `onSkip`: the user skipped, a sensor was missing/declined, the stream dropped, or a feature came
 *   out null. Nothing is posted; the server routes the test to the fallback floor (contracts §1).
 * - Call exactly one of them, once. Render a skip button with data-testid="test-skip-btn" at all times.
 * - Stop cameras, sockets, timers and listeners on unmount.
 */
export type TestProps<T extends TestId = TestId> = {
  params: PlanParams<T>;
  session: Session;
  device: Device;
  /** prefers-reduced-motion: reduce. Gentler transitions; the test itself still runs. */
  reducedMotion: boolean;
  onComplete(result: TestResult): void;
  onSkip(): void;
};

/** Contract feature keys per test (contracts §2) and their JSON type. */
export const FEATURE_KEYS: Record<TestId, readonly string[]> = {
  pursuit: ["lag_ms", "overshoot", "corrections", "err_var"],
  mirror_hand: ["learning_rate", "aftereffect"],
  light_move: ["color_corr", "color_lag_ms", "size_motion_corr"],
  hand_over_face: ["onset_ms", "gesture_ok", "overlap", "landmark_glitch"],
};
const FLAGS: ReadonlySet<string> = new Set(["gesture_ok", "landmark_glitch"]);

/**
 * Every feature of the test present and well-typed: flags as booleans, the rest as finite numbers.
 * Otherwise the server counts the test as skipped (contracts §2), so PlayFlow skips it instead.
 */
export function completeFeatures(f: Record<string, unknown>, keys: readonly string[]): f is TestFeatures {
  return keys.every((k) => (FLAGS.has(k) ? typeof f[k] === "boolean" : typeof f[k] === "number" && Number.isFinite(f[k])));
}
