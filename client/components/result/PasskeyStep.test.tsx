// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinishResponse, Session } from "@/lib/api/types";

const pk = vi.hoisted(() => ({
  passkeysSupported: vi.fn(),
  runPasskey: vi.fn(),
  saveCredential: vi.fn(),
  savedCredential: vi.fn(),
}));
const api = vi.hoisted(() => {
  class ApiError extends Error {
    constructor(readonly status: number) {
      super(String(status));
    }
    get expired() {
      return this.status === 410;
    }
  }
  return { ApiError, finishSession: vi.fn() };
});
vi.mock("@/lib/passkey", () => pk);
vi.mock("@/lib/api/client", () => api);

import { PasskeyStep } from "./PasskeyStep";

const session: Session = { session_id: "s", nonce: "n", plan: [], traps: [] };
const fam = { motor: 0, physical: 0, behaviour: 0, env: 0, trap: 0 };
const r = (decision: FinishResponse["decision"]): FinishResponse => ({ humanness: 0.5, decision, families: fam, reasons: [] });

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const f of Object.values(pk)) f.mockReset();
  api.finishSession.mockReset();
  pk.passkeysSupported.mockReturnValue(true);
  pk.savedCredential.mockReturnValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const signInBtn = () => screen.getByTestId("passkey-btn");

describe("PasskeyStep", () => {
  it("step_up → sign in, remember the credential, /finish again; a pass hands back the new result", async () => {
    pk.runPasskey.mockResolvedValue({ ok: true, credential_id: "c1" });
    api.finishSession.mockResolvedValue(r("pass"));
    const onUpdated = vi.fn();
    render(<PasskeyStep session={session} result={r("step_up")} onUpdated={onUpdated} />);
    fireEvent.click(signInBtn());
    await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(r("pass")));
    expect(pk.runPasskey).toHaveBeenCalledWith("auth", session);
    expect(pk.saveCredential).toHaveBeenCalledWith("c1");
  });

  it("still step_up after the sign-in: 'confirmed' only when the server's answer says it counted; no second button", async () => {
    const counted = { ...r("step_up"), reasons: ["Tests not completed (Pursuit): passkey confirmed, lower limit applies"] };
    pk.runPasskey.mockResolvedValue({ ok: true, credential_id: "c1" });
    api.finishSession.mockResolvedValue(counted);
    const { rerender } = render(<PasskeyStep session={session} result={r("step_up")} onUpdated={vi.fn()} />);
    fireEvent.click(signInBtn());
    await waitFor(() => expect(api.finishSession).toHaveBeenCalled());
    rerender(<PasskeyStep session={session} result={counted} onUpdated={vi.fn()} />);
    await screen.findByText(/^Passkey confirmed/);
    expect(screen.queryByTestId("passkey-btn")).toBeNull();
  });

  it("a sign-in the server didn't count (passkey saved after the check started): no 'confirmed', says why", async () => {
    const notCounted = { ...r("step_up"), reasons: ["High-risk action: confirm with a passkey you registered earlier"] };
    pk.runPasskey.mockResolvedValue({ ok: true, credential_id: "new" });
    api.finishSession.mockResolvedValue(notCounted);
    const { rerender } = render(<PasskeyStep session={session} result={r("step_up")} onUpdated={vi.fn()} />);
    fireEvent.click(signInBtn());
    await screen.findByText(/Your passkey went through, but the result is still one more step/);
    rerender(<PasskeyStep session={session} result={notCounted} onUpdated={vi.fn()} />);
    expect(screen.queryByText(/Passkey confirmed/)).toBeNull();
    expect(screen.queryByTestId("passkey-btn")).toBeNull();
    cleanup();
    // The bank phone signed in before its first /finish: the same rule from the first render.
    render(<PasskeyStep session={session} result={notCounted} signedIn onUpdated={vi.fn()} />);
    expect(screen.queryByText(/Passkey confirmed/)).toBeNull();
    expect(screen.getByText(/saved before the check started/)).toBeTruthy();
  });

  it("signed in on another step-up (hidden page hint): neutral message, no claim about when the passkey was saved", () => {
    const trap = { ...r("step_up"), reasons: ["Hidden page hint followed: confirm in person"] };
    render(<PasskeyStep session={session} result={trap} signedIn onUpdated={vi.fn()} />);
    expect(screen.getByText("Your passkey went through, but the result is still one more step: the reasons above say why.")).toBeTruthy();
    expect(screen.queryByText(/saved before the check started/)).toBeNull();
    expect(screen.queryByText(/Passkey confirmed/)).toBeNull();
  });

  it("a cancelled sign-in can be retried, and offers to save a passkey; saving registers it", async () => {
    pk.runPasskey.mockRejectedValueOnce(new DOMException("cancelled", "NotAllowedError"));
    render(<PasskeyStep session={session} result={r("step_up")} onUpdated={vi.fn()} />);
    fireEvent.click(signInBtn());
    await screen.findByText(/didn't go through/);
    expect(signInBtn().textContent).toContain("Try the passkey again");
    expect(api.finishSession).not.toHaveBeenCalled();
    let resolve!: (v: unknown) => void;
    pk.runPasskey.mockReturnValueOnce(new Promise((res) => (resolve = res)));
    fireEvent.click(screen.getByRole("button", { name: "Save a passkey on this device" }));
    // While registering, the save button shows the wait; the sign-in button doesn't pretend to run.
    expect(screen.getByRole("button", { name: "Saving your passkey…" })).toBeTruthy();
    expect(signInBtn().textContent).not.toContain("Waiting");
    resolve({ ok: true, credential_id: "c2" });
    await screen.findByText(/Passkey saved/);
    expect(pk.runPasskey).toHaveBeenLastCalledWith("register", session);
    expect(pk.saveCredential).toHaveBeenCalledWith("c2");
  });

  it("/finish failing after a good sign-in: says so and retries /finish only; a 410 goes to the timed-out screen", async () => {
    pk.runPasskey.mockResolvedValue({ ok: true, credential_id: "c1" });
    api.finishSession.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(r("pass"));
    const onUpdated = vi.fn();
    render(<PasskeyStep session={session} result={r("step_up")} onUpdated={onUpdated} />);
    fireEvent.click(signInBtn());
    fireEvent.click(await screen.findByRole("button", { name: "Update my result" }));
    await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(r("pass")));
    expect(pk.runPasskey).toHaveBeenCalledTimes(1);
    cleanup();
    api.finishSession.mockRejectedValueOnce(new api.ApiError(410));
    const onExpired = vi.fn();
    render(<PasskeyStep session={session} result={r("step_up")} onUpdated={vi.fn()} onExpired={onExpired} />);
    fireEvent.click(signInBtn());
    await waitFor(() => expect(onExpired).toHaveBeenCalledTimes(1));
  });

  it("a 410 during the sign-in or the save goes to the timed-out screen", async () => {
    pk.runPasskey.mockRejectedValue(new api.ApiError(410));
    const onExpired = vi.fn();
    render(<PasskeyStep session={session} result={r("pass")} onUpdated={vi.fn()} onExpired={onExpired} />);
    fireEvent.click(screen.getByRole("button", { name: "Save a passkey for next time" }));
    await waitFor(() => expect(onExpired).toHaveBeenCalledTimes(1));
    cleanup();
    render(<PasskeyStep session={session} result={r("step_up")} onUpdated={vi.fn()} onExpired={onExpired} />);
    fireEvent.click(signInBtn());
    await waitFor(() => expect(onExpired).toHaveBeenCalledTimes(2));
  });

  it("after saving a passkey on a step-up, sign-in isn't offered again (it can't confirm this session)", async () => {
    pk.runPasskey.mockRejectedValueOnce(new Error("cancel")).mockResolvedValueOnce({ ok: true, credential_id: "c2" });
    render(<PasskeyStep session={session} result={r("step_up")} onUpdated={vi.fn()} />);
    fireEvent.click(signInBtn());
    fireEvent.click(await screen.findByRole("button", { name: "Save a passkey on this device" }));
    await screen.findByText(/Passkey saved/);
    expect(screen.queryByTestId("passkey-btn")).toBeNull();
  });

  it("a failed save says so and can be tried again", async () => {
    pk.runPasskey.mockRejectedValue(new Error("nope"));
    render(<PasskeyStep session={session} result={r("pass")} onUpdated={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save a passkey for next time" }));
    await screen.findByText(/wasn't saved/);
    expect(screen.getByRole("button", { name: "Save a passkey for next time" })).toBeTruthy();
  });

  it("the retry of /finish failing again (not 410) keeps the retry", async () => {
    pk.runPasskey.mockResolvedValue({ ok: true, credential_id: "c1" });
    api.finishSession.mockRejectedValue(new Error("offline"));
    render(<PasskeyStep session={session} result={r("step_up")} onUpdated={vi.fn()} />);
    fireEvent.click(signInBtn());
    fireEvent.click(await screen.findByRole("button", { name: "Update my result" }));
    await waitFor(() => expect(api.finishSession).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Update my result" })).toBeTruthy();
  });

  it("pass: no sign-in, only an offer to save one when the device has none", () => {
    render(<PasskeyStep session={session} result={r("pass")} onUpdated={vi.fn()} />);
    expect(screen.queryByTestId("passkey-btn")).toBeNull();
    expect(screen.getByRole("button", { name: "Save a passkey for next time" })).toBeTruthy();
    cleanup();
    pk.savedCredential.mockReturnValue("c1");
    render(<PasskeyStep session={session} result={r("pass")} onUpdated={vi.fn()} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("escalate or no WebAuthn: nothing to show", () => {
    expect(render(<PasskeyStep session={session} result={r("escalate")} onUpdated={vi.fn()} />).container.innerHTML).toBe("");
    cleanup();
    pk.passkeysSupported.mockReturnValue(false);
    expect(render(<PasskeyStep session={session} result={r("step_up")} onUpdated={vi.fn()} />).container.innerHTML).toBe("");
  });
});
