// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FinishResponse, Session } from "@/lib/api/types";

const pk = vi.hoisted(() => ({
  passkeysSupported: vi.fn(() => true),
  runPasskey: vi.fn(),
  saveCredential: vi.fn(),
  savedCredential: vi.fn(() => undefined as string | undefined),
}));
const api = vi.hoisted(() => ({ finishSession: vi.fn() }));
vi.mock("@/lib/passkey", () => pk);
vi.mock("@/lib/api/client", () => api);

import { PasskeyStep } from "./PasskeyStep";

const session: Session = { session_id: "s", nonce: "n", plan: [], traps: [] };
const fam = { motor: 0, physical: 0, behaviour: 0, env: 0, trap: 0 };
const r = (decision: FinishResponse["decision"]): FinishResponse => ({ humanness: 0.5, decision, families: fam, reasons: [] });

beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PasskeyStep", () => {
  it("step_up: sign in, remember the credential, /finish again, hand back the new result", async () => {
    pk.runPasskey.mockResolvedValue({ ok: true, credential_id: "c1" });
    api.finishSession.mockResolvedValue(r("pass"));
    const onUpdated = vi.fn();
    render(<PasskeyStep session={session} result={r("step_up")} onUpdated={onUpdated} />);
    fireEvent.click(screen.getByTestId("passkey-btn"));
    await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(r("pass")));
    expect(pk.runPasskey).toHaveBeenCalledWith("auth", session);
    expect(pk.saveCredential).toHaveBeenCalledWith("c1");
  });

  it("a cancelled or failed sign-in offers to save a passkey; saving registers it", async () => {
    pk.runPasskey.mockRejectedValueOnce(new DOMException("cancelled", "NotAllowedError"));
    render(<PasskeyStep session={session} result={r("step_up")} onUpdated={vi.fn()} />);
    fireEvent.click(screen.getByTestId("passkey-btn"));
    const save = await screen.findByRole("button", { name: "Save a passkey on this device" });
    expect(api.finishSession).not.toHaveBeenCalled();
    pk.runPasskey.mockResolvedValueOnce({ ok: true, credential_id: "c2" });
    fireEvent.click(save);
    await screen.findByText(/Passkey saved/);
    expect(pk.runPasskey).toHaveBeenLastCalledWith("register", session);
    expect(pk.saveCredential).toHaveBeenCalledWith("c2");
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
