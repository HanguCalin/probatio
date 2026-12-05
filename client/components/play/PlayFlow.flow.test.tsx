// @vitest-environment jsdom
// The test gates and the result screen: registry tests replaced by a stub with complete/skip buttons.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/api/types";
import type { TestProps } from "@/components/tests/types";

class FakeApiError extends Error {
  constructor(readonly status: number) {
    super(String(status));
  }
  get expired() {
    return this.status === 410;
  }
}
const api = vi.hoisted(() => ({
  createSession: vi.fn(),
  postResults: vi.fn(),
  postSignals: vi.fn(),
  finishSession: vi.fn(),
  isMock: vi.fn(() => false),
  warmUp: vi.fn(),
  ApiError: null as unknown,
}));
api.ApiError = FakeApiError;
vi.mock("@/lib/api/client", () => api);
const passive = vi.hoisted(() => ({
  startPassive: vi.fn(),
  resetPassive: vi.fn(),
  setCameraLabel: vi.fn(),
  passiveFeatures: vi.fn(() => ({})),
  trapFields: vi.fn(() => ({})),
}));
vi.mock("@/lib/passive", () => passive);
vi.mock("@/lib/permissions", () => ({
  detectDevice: () => "laptop",
  requestCamera: () => Promise.resolve("granted"),
  requestMotion: () => Promise.resolve("unavailable"),
  cameraUnavailableReason: () => "no_camera",
  openedCameraLabel: () => undefined,
}));

const GOOD = { lag_ms: 180, overshoot: 0.1, corrections: 12, err_var: 0.3 };
const MIRROR = { learning_rate: 0.5, aftereffect: 0.3 };
/** Every rendered test's callbacks, so a test can fire a stale one after its gate is gone. */
const captured = vi.hoisted(() => [] as { onComplete: TestProps["onComplete"]; onSkip: TestProps["onSkip"] }[]);
const setMockOnly = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/mock", () => ({ setMockOnly }));
function Stub({ onComplete, onSkip }: TestProps) {
  captured.push({ onComplete, onSkip });
  return (
    <div>
      <button onClick={() => onComplete({ features: GOOD, client_duration_ms: 10000 })}>stub-complete</button>
      <button onClick={() => onComplete({ features: MIRROR, client_duration_ms: 20000 })}>stub-complete-mirror</button>
      <button onClick={() => { onComplete({ features: GOOD, client_duration_ms: 1 }); onComplete({ features: GOOD, client_duration_ms: 2 }); }}>stub-twice</button>
      <button onClick={() => onComplete({ features: { ...GOOD, lag_ms: null } as never, client_duration_ms: 1 })}>stub-incomplete</button>
      <button onClick={() => { onSkip(); onComplete({ features: GOOD, client_duration_ms: 1 }); }}>stub-skip-then-complete</button>
      <button data-testid="test-skip-btn" onClick={onSkip}>skip</button>
    </div>
  );
}
vi.mock("@/components/tests/registry", () => ({
  TEST_COMPONENTS: { pursuit: Stub, light_move: Stub, hand_over_face: Stub, mirror_hand: Stub },
}));

import { PlayFlow } from "./PlayFlow";

const session: Session = { session_id: "s1", nonce: "n", plan: [{ test: "pursuit", params: { duration_ms: 10000 } }], traps: [] };
const finish = { humanness: 0.93, decision: "pass", families: { motor: 1.6, physical: 0, behaviour: 0.8, env: 0, trap: 0 }, reasons: ["Pursuit lag 182 ms (human range)"] };

async function toFirstTest() {
  render(<PlayFlow />);
  fireEvent.click(await screen.findByTestId("start-btn"));
  fireEvent.click(await screen.findByTestId("sensors-allow-btn"));
  fireEvent.click(await screen.findByTestId("test-next-btn"));
  await screen.findByText("stub-complete");
}
const row = () => screen.getByText("Follow the shape", { selector: "li span" }).closest("li")!;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  api.createSession.mockResolvedValue(session);
  api.postResults.mockResolvedValue(undefined);
  api.postSignals.mockResolvedValue(undefined);
  api.finishSession.mockResolvedValue(finish);
  api.warmUp.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  captured.length = 0;
  vi.restoreAllMocks();
  Object.values(api).forEach((f) => typeof f === "function" && "mockReset" in f && (f as ReturnType<typeof vi.fn>).mockReset());
  window.history.replaceState(null, "", "/");
});

describe("PlayFlow test gates and result", () => {
  it("complete → posts /results, gate Cleared; then /signals before /finish and the result card", async () => {
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-complete"));
    const card = await screen.findByTestId("result-card");
    expect(api.postResults).toHaveBeenCalledWith(session, "pursuit", GOOD, 10000);
    expect(row().textContent).toContain("Cleared");
    expect(card.textContent).toContain("93% human");
    expect(card.querySelector('[role="img"]')?.getAttribute("aria-label")).toMatch(/Your result/);
    expect(api.postSignals.mock.invocationCallOrder[0]).toBeLessThan(api.finishSession.mock.invocationCallOrder[0]);
    expect(api.finishSession).toHaveBeenCalledTimes(1);
  });

  it("skip → posts nothing, gate Skipped; a late complete after skip is ignored", async () => {
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-skip-then-complete"));
    await screen.findByTestId("result-card");
    expect(api.postResults).not.toHaveBeenCalled();
    expect(row().textContent).toContain("Skipped");
  });

  it("two completes in one tick post once", async () => {
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-twice"));
    await screen.findByTestId("result-card");
    expect(api.postResults).toHaveBeenCalledTimes(1);
  });

  it("incomplete features → nothing posted, gate Skipped", async () => {
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-incomplete"));
    await screen.findByTestId("result-card");
    expect(api.postResults).not.toHaveBeenCalled();
    expect(row().textContent).toContain("Skipped");
  });

  it("a failed post counts as skipped and the flow goes on", async () => {
    api.postResults.mockRejectedValue(new Error("offline"));
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-complete"));
    await screen.findByTestId("result-card");
    expect(row().textContent).toContain("Skipped");
  });

  it("410 on /results → the timed-out screen, whose button starts a fresh session", async () => {
    api.postResults.mockRejectedValue(new FakeApiError(410));
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-complete"));
    fireEvent.click(await screen.findByRole("button", { name: /Start again/ }));
    await screen.findByTestId("start-btn");
    expect(api.createSession).toHaveBeenCalledTimes(2);
  });

  it("/signals failing still gets the score; /finish failing shows the error line", async () => {
    api.postSignals.mockRejectedValue(new Error("offline"));
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-complete"));
    await screen.findByTestId("result-card");
    cleanup();
    api.finishSession.mockRejectedValue(new Error("offline"));
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-complete"));
    await screen.findByText(/couldn.t get your score/);
  });

  it("?actor=browser_use is sent; an unknown actor falls back to human", async () => {
    window.history.replaceState(null, "", "/play?actor=browser_use");
    render(<PlayFlow />);
    await waitFor(() => expect(api.createSession).toHaveBeenCalledWith(expect.objectContaining({ actor: "browser_use" })));
    cleanup();
    window.history.replaceState(null, "", "/play?actor=root");
    render(<PlayFlow />);
    await waitFor(() => expect(api.createSession).toHaveBeenLastCalledWith(expect.objectContaining({ actor: "human" })));
  });
});

describe("PlayFlow: late callbacks and timeouts", () => {
  const two: Session = { ...session, plan: [session.plan[0], { test: "mirror_hand", params: { angle_deg: 40 } }] };

  it("a stale callback from an earlier test, after the result screen is up, changes nothing", async () => {
    api.createSession.mockResolvedValue(two);
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-complete"));
    await waitFor(() => expect(row().textContent).toContain("Cleared"));
    const first = captured[0];
    fireEvent.click(await screen.findByTestId("test-skip-btn"));
    await screen.findByTestId("result-card");
    first.onSkip();
    first.onComplete({ features: GOOD, client_duration_ms: 1 });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId("result-card")).toBeTruthy();
    expect(row().textContent).toContain("Cleared");
    expect(api.postResults).toHaveBeenCalledTimes(1);
    expect(api.finishSession).toHaveBeenCalledTimes(1);
  });

  it("410 on /finish → the timed-out screen", async () => {
    api.finishSession.mockRejectedValue(new FakeApiError(410));
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-complete"));
    expect(await screen.findByText("This check timed out")).toBeTruthy();
  });

  it("?only= reaches the mock in mock mode, and not with a real server", async () => {
    window.history.replaceState(null, "", "/play?only=mirror_hand");
    api.isMock.mockReturnValue(true);
    render(<PlayFlow />);
    await waitFor(() => expect(setMockOnly).toHaveBeenCalledWith("mirror_hand"));
    cleanup();
    setMockOnly.mockClear();
    api.isMock.mockReturnValue(false);
    render(<PlayFlow />);
    await screen.findByTestId("start-btn");
    expect(setMockOnly).not.toHaveBeenCalled();
  });
});

describe("PlayFlow result: passkey step-up updates the card", () => {
  it("a sign-in that turns step_up into pass changes the decision on the card", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    vi.spyOn(pk, "runPasskey").mockResolvedValue({ ok: true, credential_id: "c1" });
    api.finishSession.mockResolvedValueOnce({ ...finish, decision: "step_up", humanness: 0.55 }).mockResolvedValueOnce(finish);
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-complete"));
    const card = await screen.findByTestId("result-card");
    expect(card.textContent).toContain("One more step needed");
    fireEvent.click(screen.getByTestId("passkey-btn"));
    await waitFor(() => expect(card.textContent).toContain("You're through"));
    expect(card.textContent).toContain("93% human");
  });
});
