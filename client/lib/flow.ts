import type { Access } from "./permissions";

export type Outcome = "cleared" | "skipped";
export type Need = "camera" | "motion";

/** What the gate sequence needs to know. Gate 0 is the access gate, 1..n are the tests. */
export type FlowState = {
  needs: (Need[] | undefined)[];
  step: number;
  camera: Access;
  motion: Access;
  outcomes: Record<number, Outcome>;
};

/** Access has been asked and answered (not idle, not waiting for the browser). */
export function hasAsked(s: Pick<FlowState, "camera">): boolean {
  return s.camera !== "idle" && s.camera !== "asking";
}

/** A test whose sensor is not granted is skipped as soon as access resolves (it routes to the fallback later). */
export function isBlocked(s: FlowState, i: number): boolean {
  if (!hasAsked(s) || i <= 0) return false;
  const access = { camera: s.camera === "granted", motion: s.motion === "granted" };
  return (s.needs[i] ?? []).some((n) => !access[n]);
}

/** The next gate after `from` that is not blocked; `needs.length` means the result screen. */
export function nextOpen(s: FlowState, from: number): number {
  let i = from + 1;
  while (i < s.needs.length && isBlocked(s, i)) i++;
  return i;
}

/** What the gate list shows for gate `i`; undefined = not decided yet. */
export function outcomeOf(s: FlowState, i: number): Outcome | undefined {
  if (s.outcomes[i]) return s.outcomes[i];
  if (isBlocked(s, i)) return "skipped";
  if (i === 0 && s.step === 0 && s.camera === "granted") return "cleared";
  return undefined;
}
