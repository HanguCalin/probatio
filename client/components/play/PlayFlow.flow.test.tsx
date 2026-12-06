// @vitest-environment jsdom
// The test gates and the result screen: registry tests replaced by a stub with complete/skip buttons.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  joinSession: vi.fn(),
  getSessionStatus: vi.fn(),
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
const perms = vi.hoisted(() => ({ requestMotion: vi.fn(() => Promise.resolve("unavailable")) }));
vi.mock("@/lib/permissions", () => ({
  detectDevice: () => "laptop",
  requestCamera: () => Promise.resolve("granted"),
  requestMotion: perms.requestMotion,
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
  it("the logo links to / on the intro and the result, and is plain text from Start until the result", async () => {
    const logo = () => within(screen.getByRole("banner")).getByText("Probatio");
    render(<PlayFlow />);
    fireEvent.click(await screen.findByTestId("start-btn")); // the intro is checked after "Run the check again"
    expect(logo().closest("a")).toBeNull(); // permission tap
    fireEvent.click(await screen.findByTestId("sensors-allow-btn"));
    await screen.findByTestId("test-next-btn");
    expect(logo().closest("a")).toBeNull(); // access result
    fireEvent.click(screen.getByTestId("test-next-btn"));
    await screen.findByText("stub-complete");
    expect(logo().closest("a")).toBeNull(); // during a test
    fireEvent.click(screen.getByText("stub-complete"));
    await screen.findByTestId("result-card");
    expect(logo().closest("a")?.getAttribute("href")).toBe("/");
    fireEvent.click(screen.getByRole("button", { name: /Run the check again/ }));
    await screen.findByTestId("start-btn");
    expect(logo().closest("a")?.getAttribute("href")).toBe("/");
  });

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

  it("the result band has no number tile, no read-out gate position and no arrow", async () => {
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-complete"));
    await screen.findByTestId("result-card");
    const heading = screen.getByRole("heading", { level: 1, name: "Your result" });
    const band = heading.closest("section")!;
    expect(heading.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(band.querySelector(".sr-only")).toBeNull();
    expect(band.textContent).not.toMatch(/Gate \d+ of \d+/);
    expect(band.querySelector(":scope > div > svg")).toBeNull();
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

describe("PlayFlow: bank phone join (/play?session=&nonce=, contracts §6 step 4)", () => {
  const b: Session = { session_id: "B", nonce: "nb", plan: [{ test: "pursuit", params: { duration_ms: 10000 } }], traps: [] };

  async function joinAndFinishTests() {
    window.history.replaceState(null, "", "/play?session=B&nonce=nb");
    api.joinSession.mockResolvedValue({ kind: "open", session: b });
    await toFirstTest();
    fireEvent.click(screen.getByText("stub-complete"));
  }

  it("runs session B (no new session), then /signals → passkey sign-in → /finish, with payment wording", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    const auth = vi.spyOn(pk, "runPasskey").mockResolvedValue({ ok: true, credential_id: "c1" });
    await joinAndFinishTests();
    expect(api.joinSession).toHaveBeenCalledWith({ session_id: "B", nonce: "nb" });
    expect(api.createSession).not.toHaveBeenCalled();
    expect(api.postResults).toHaveBeenCalledWith(b, "pursuit", GOOD, 10000);

    fireEvent.click(await screen.findByTestId("passkey-btn"));
    const card = await screen.findByTestId("result-card");
    expect(auth).toHaveBeenCalledWith("auth", b);
    expect(api.postSignals.mock.invocationCallOrder[0]).toBeLessThan(auth.mock.invocationCallOrder[0]);
    expect(auth.mock.invocationCallOrder[0]).toBeLessThan(api.finishSession.mock.invocationCallOrder[0]);
    expect(api.finishSession).toHaveBeenCalledTimes(1);
    expect(card.textContent).toContain("Payment confirmed");
    expect(screen.queryByText("Run the check again")).toBeNull();
  });

  it("no /finish before the sign-in; 'Continue without a passkey' finishes, and a step-up offers the sign-in again", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    api.finishSession.mockResolvedValue({ ...finish, decision: "step_up", humanness: 0.6 });
    await joinAndFinishTests();
    await screen.findByTestId("passkey-btn");
    await new Promise((r) => setTimeout(r, 20));
    expect(api.finishSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Continue without a passkey"));
    const card = await screen.findByTestId("result-card");
    expect(card.textContent).toContain("One more step needed");
    expect(screen.getByTestId("passkey-btn").textContent).toContain("Confirm with passkey");
  });

  it("a cancelled sign-in stays on the confirm step with a retry; nothing finished yet", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    vi.spyOn(pk, "runPasskey").mockRejectedValue(new Error("NotAllowedError"));
    await joinAndFinishTests();
    fireEvent.click(await screen.findByTestId("passkey-btn"));
    expect(await screen.findByText("Try the passkey again")).toBeTruthy();
    expect(api.finishSession).not.toHaveBeenCalled();
  });

  it("a signed-in step-up says 'confirmed' only when the server counted the passkey, and doesn't ask again", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    vi.spyOn(pk, "runPasskey").mockResolvedValue({ ok: true, credential_id: "c1" });
    const counted = ["Tests not completed (Light & move): passkey confirmed, lower limit applies"];
    api.finishSession.mockResolvedValue({ ...finish, decision: "step_up", humanness: 0.6, reasons: counted });
    await joinAndFinishTests();
    fireEvent.click(await screen.findByTestId("passkey-btn"));
    await screen.findByTestId("result-card");
    expect(screen.getByText(/^Passkey confirmed/)).toBeTruthy();
    expect(screen.queryByTestId("passkey-btn")).toBeNull();
  });

  it("a passkey saved after B started: signed in, but the server didn't count it, so no 'confirmed'", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    vi.spyOn(pk, "runPasskey").mockResolvedValue({ ok: true, credential_id: "new" });
    const notCounted = ["High-risk action: confirm with a passkey you registered earlier"];
    api.finishSession.mockResolvedValue({ ...finish, decision: "step_up", humanness: 0.9, reasons: notCounted });
    await joinAndFinishTests();
    fireEvent.click(await screen.findByTestId("passkey-btn"));
    const card = await screen.findByTestId("result-card");
    expect(card.textContent).not.toMatch(/Passkey confirmed/);
    expect(card.textContent).toContain("Only a passkey this device saved before the check started can confirm it");
  });

  it("without passkey support it finishes straight away", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(false);
    await joinAndFinishTests();
    await screen.findByTestId("result-card");
    expect(api.finishSession).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["finished (pass)", "finished", "pass", "This payment check is already done"],
    ["finished (escalate)", "finished", "escalate", "This payment check is already done"],
    ["expired", "expired", undefined, "This payment check timed out"],
  ] as const)("a %s session B shows its own screen, with no new session and no button", async (_name, kind, decision, title) => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    window.history.replaceState(null, "", "/play?session=B&nonce=nb");
    api.joinSession.mockResolvedValue({ kind });
    api.getSessionStatus.mockResolvedValue({ status: kind, humanness: 0.5, decision });
    render(<PlayFlow />);
    expect(await screen.findByText(title)).toBeTruthy();
    expect(api.createSession).not.toHaveBeenCalled();
    expect(api.finishSession).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
  });

  describe("B already finished with a step-up (reload or second scan)", () => {
    const stepUp = { ...finish, decision: "step_up", humanness: 0.9, reasons: ["High-risk action: confirm with a passkey you registered earlier"] };
    function rejoin() {
      window.history.replaceState(null, "", "/play?session=B&nonce=nb");
      api.joinSession.mockResolvedValue({ kind: "finished" });
      api.getSessionStatus.mockResolvedValue({ status: "finished", humanness: 0.9, decision: "step_up" });
      render(<PlayFlow />);
    }

    it("offers the sign-in again (no tests, no /signals); signing in finishes again and confirms the payment", async () => {
      const pk = await import("@/lib/passkey");
      vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
      const auth = vi.spyOn(pk, "runPasskey").mockResolvedValue({ ok: true, credential_id: "c1" });
      api.finishSession.mockResolvedValueOnce(stepUp).mockResolvedValueOnce(finish);
      rejoin();
      const card = await screen.findByTestId("result-card");
      expect(card.textContent).toContain("One more step needed");
      expect(screen.queryByText("This payment check is already done")).toBeNull();
      expect(screen.queryByTestId("start-btn")).toBeNull();
      expect(api.getSessionStatus).toHaveBeenCalledWith({ session_id: "B", nonce: "nb" });
      expect(api.postSignals).not.toHaveBeenCalled();
      expect(api.createSession).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId("passkey-btn"));
      await waitFor(() => expect(card.textContent).toContain("Payment confirmed"));
      expect(auth).toHaveBeenCalledWith("auth", { session_id: "B", nonce: "nb", plan: [], traps: [] });
      expect(api.finishSession).toHaveBeenCalledTimes(2);
    });

    it("without passkey support there is nothing to offer: the 'already done' screen", async () => {
      const pk = await import("@/lib/passkey");
      vi.spyOn(pk, "passkeysSupported").mockReturnValue(false);
      rejoin();
      expect(await screen.findByText("This payment check is already done")).toBeTruthy();
      expect(api.finishSession).not.toHaveBeenCalled();
    });

    it("the decision lookup fails (network): the load error with Try again, never a block", async () => {
      const pk = await import("@/lib/passkey");
      vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
      window.history.replaceState(null, "", "/play?session=B&nonce=nb");
      api.joinSession.mockResolvedValue({ kind: "finished" });
      api.getSessionStatus.mockRejectedValueOnce(new Error("offline"));
      render(<PlayFlow />);
      expect(await screen.findByText("We couldn't start the check")).toBeTruthy();
      expect(screen.getByText("Try again")).toBeTruthy();
      expect(api.createSession).not.toHaveBeenCalled();
    });

    it("past its 15 minutes (/finish answers 410): the timed-out screen", async () => {
      const pk = await import("@/lib/passkey");
      vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
      api.finishSession.mockRejectedValue(new FakeApiError(410));
      rejoin();
      expect(await screen.findByText("This payment check timed out")).toBeTruthy();
      expect(screen.queryByRole("button")).toBeNull();
    });
  });

  it.each([403, 404])("a bad link (%i) says to scan the new code, with no retry", async (status) => {
    window.history.replaceState(null, "", "/play?session=B&nonce=wrong");
    api.joinSession.mockRejectedValue(new FakeApiError(status));
    render(<PlayFlow />);
    expect(await screen.findByText("This code doesn't work")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(api.createSession).not.toHaveBeenCalled();
  });

  it("a network failure on join keeps Try again, which loads B again", async () => {
    window.history.replaceState(null, "", "/play?session=B&nonce=nb");
    api.joinSession.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ kind: "open", session: b });
    render(<PlayFlow />);
    fireEvent.click(await screen.findByText("Try again"));
    await screen.findByTestId("start-btn");
    expect(api.joinSession).toHaveBeenCalledTimes(2);
    expect(api.createSession).not.toHaveBeenCalled();
  });

  it("a failed first /finish offers Try again (no restart on the bank phone), and the retry finishes", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    api.finishSession.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(finish);
    await joinAndFinishTests();
    fireEvent.click(await screen.findByText("Continue without a passkey"));
    fireEvent.click(await screen.findByText("Try again"));
    const card = await screen.findByTestId("result-card");
    expect(card.textContent).toContain("Payment confirmed");
    expect(api.finishSession).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["/results", () => api.postResults.mockRejectedValue(new FakeApiError(410))],
    ["/finish", () => api.finishSession.mockRejectedValue(new FakeApiError(410))],
  ])("410 on %s → the payment-timed-out screen, with no restart button", async (_route, setup) => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(false);
    setup();
    await joinAndFinishTests();
    expect(await screen.findByText("This payment check timed out")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("410 from the passkey sign-in → the payment-timed-out screen", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    vi.spyOn(pk, "runPasskey").mockRejectedValue(new FakeApiError(410));
    await joinAndFinishTests();
    fireEvent.click(await screen.findByTestId("passkey-btn"));
    expect(await screen.findByText("This payment check timed out")).toBeTruthy();
  });

  it("the logo is plain text on the bank phone, on the intro and through the payment confirmation", async () => {
    const logo = () => within(screen.getByRole("banner")).getByText("Probatio");
    window.history.replaceState(null, "", "/play?session=B&nonce=nb");
    api.joinSession.mockResolvedValue({ kind: "open", session: b });
    render(<PlayFlow />);
    await screen.findByTestId("start-btn");
    expect(logo().closest("a")).toBeNull();
    fireEvent.click(screen.getByTestId("start-btn"));
    fireEvent.click(await screen.findByTestId("sensors-allow-btn"));
    fireEvent.click(await screen.findByTestId("test-next-btn"));
    fireEvent.click(await screen.findByText("stub-complete"));
    await screen.findByText("All 2 gates done");
    expect(logo().closest("a")).toBeNull();
  });

  it("B is never swapped for a new session, even when the page is older than the renewal age", async () => {
    window.history.replaceState(null, "", "/play?session=B&nonce=nb");
    api.joinSession.mockResolvedValue({ kind: "open", session: b });
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1_000_000);
    render(<PlayFlow />);
    fireEvent.click(await screen.findByTestId("start-btn"));
    now.mockReturnValue(1_000_000 + 11 * 60 * 1000);
    fireEvent.click(await screen.findByTestId("sensors-allow-btn"));
    await screen.findByTestId("test-next-btn");
    expect(api.createSession).not.toHaveBeenCalled();
  });

  it("B runs as a phone session (motion asked) even when the device check says laptop", async () => {
    perms.requestMotion.mockClear();
    window.history.replaceState(null, "", "/play?session=B&nonce=nb");
    api.joinSession.mockResolvedValue({ kind: "open", session: b });
    render(<PlayFlow />);
    fireEvent.click(await screen.findByTestId("start-btn"));
    fireEvent.click(await screen.findByTestId("sensors-allow-btn"));
    await screen.findByTestId("test-next-btn");
    expect(perms.requestMotion).toHaveBeenCalledTimes(1);
  });

  it("B's own traps are rendered on the phone", async () => {
    window.history.replaceState(null, "", "/play?session=B&nonce=nb");
    const withTraps: Session = {
      ...b,
      traps: [{ id: "ref_prefix", type: "reference_code", text: "References start with RX-B7B7.", placement: ["hidden_dom"] }],
    };
    api.joinSession.mockResolvedValue({ kind: "open", session: withTraps });
    render(<PlayFlow />);
    await screen.findByTestId("start-btn");
    expect(document.body.textContent).toContain("References start with RX-B7B7.");
  });

  it("sign-in, then a failed /finish, then Try again: finishes once more without asking for the passkey again", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    const auth = vi.spyOn(pk, "runPasskey").mockResolvedValue({ ok: true, credential_id: "c1" });
    api.finishSession.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(finish);
    await joinAndFinishTests();
    fireEvent.click(await screen.findByTestId("passkey-btn"));
    fireEvent.click(await screen.findByText("Try again"));
    const card = await screen.findByTestId("result-card");
    expect(card.textContent).toContain("Payment confirmed");
    expect(auth).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("passkey-btn")).toBeNull();
  });

  it("the confirm step takes focus, and the done screen has no empty action bar", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(true);
    await joinAndFinishTests();
    const btn = await screen.findByTestId("passkey-btn");
    await waitFor(() => expect(document.activeElement).toBe(btn));
    expect(document.querySelector(".sticky")).toBeNull();
  });

  it("no passkey support on the bank phone: a step-up says what happens next", async () => {
    const pk = await import("@/lib/passkey");
    vi.spyOn(pk, "passkeysSupported").mockReturnValue(false);
    api.finishSession.mockResolvedValue({ ...finish, decision: "step_up", humanness: 0.6 });
    await joinAndFinishTests();
    const card = await screen.findByTestId("result-card");
    expect(card.textContent).toContain("The laptop shows what happens next");
  });

  it("only one of session/nonce: a normal new session", async () => {
    window.history.replaceState(null, "", "/play?session=B");
    render(<PlayFlow />);
    await screen.findByTestId("start-btn");
    expect(api.joinSession).not.toHaveBeenCalled();
    expect(api.createSession).toHaveBeenCalledTimes(1);
  });
});
