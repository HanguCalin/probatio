// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@/lib/api/types";
import type { Access } from "@/lib/permissions";

const api = vi.hoisted(() => ({ createSession: vi.fn(), warmUp: vi.fn(() => Promise.resolve()) }));
const perms = vi.hoisted(() => ({
  detectDevice: vi.fn(() => "laptop" as const),
  requestCamera: vi.fn<() => Promise<Access>>(),
  requestMotion: vi.fn<() => Promise<Access>>(),
  cameraUnavailableReason: vi.fn(() => "no_camera" as const),
  openedCameraLabel: vi.fn(() => "FaceTime HD Camera"),
}));
vi.mock("@/lib/api/client", () => api);
const passive = vi.hoisted(() => ({
  startPassive: vi.fn(),
  resetPassive: vi.fn(),
  setCameraLabel: vi.fn(),
  passiveFeatures: vi.fn(() => ({})),
  trapFields: vi.fn(() => ({})),
}));
vi.mock("@/lib/passive", () => passive);
vi.mock("@/lib/permissions", () => perms);

import { PlayFlow } from "./PlayFlow";

const laptopSession = (id = "s1"): Session => ({
  session_id: id,
  nonce: "n",
  plan: [
    { test: "pursuit", params: { duration_ms: 10000 } },
    { test: "hand_over_face", params: { commands: ["touch_nose"] } },
    { test: "mirror_hand", params: { angle_deg: 40 } },
  ],
  traps: [],
});

const T0 = 1_800_000_000_000;
const ELEVEN_MINUTES = 11 * 60 * 1000;
const startBtn = () => screen.findByTestId("start-btn");
/** Start, then the permission tap (contracts §4: start-btn, then sensors-allow-btn). */
async function allowBtn() {
  fireEvent.click(await startBtn());
  return screen.findByTestId("sensors-allow-btn");
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(T0);
  vi.spyOn(console, "error").mockImplementation(() => {});
  api.createSession.mockResolvedValue(laptopSession());
  perms.requestCamera.mockResolvedValue("granted");
  perms.requestMotion.mockResolvedValue("unavailable");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  api.createSession.mockReset();
});

describe("PlayFlow", () => {
  it("asks for a session with the detected device and leaves focus alone on first load", async () => {
    render(<PlayFlow />);
    expect(await startBtn()).toBeTruthy();
    expect(api.createSession).toHaveBeenCalledWith({ trigger: "login", risk: "low", device: "laptop", actor: "human" });
    expect(document.activeElement).toBe(document.body);
  });

  it("camera allowed: the result is announced and focus moves to the next button", async () => {
    render(<PlayFlow />);
    fireEvent.click(await allowBtn());
    const next = await screen.findByTestId("test-next-btn");
    expect(next.textContent).toContain("Next: Follow the shape");
    expect(screen.getByRole("status").textContent).toContain("Camera: Allowed.");
    await waitFor(() => expect(document.activeElement).toBe(next));
  });

  it("traps from the session are on the page; the opened camera's label goes to the passive layer only when granted", async () => {
    api.createSession.mockResolvedValue({
      ...laptopSession(),
      traps: [{ id: "ref_prefix", type: "reference_code", text: "References start with RX-1234.", placement: ["hidden_dom"] }],
    });
    render(<PlayFlow />);
    fireEvent.click(await allowBtn());
    await screen.findByTestId("test-next-btn");
    expect(document.body.textContent).toContain("References start with RX-1234.");
    expect(passive.setCameraLabel).toHaveBeenCalledWith("FaceTime HD Camera");
    expect(passive.startPassive).toHaveBeenCalled();
  });

  it("a renewed session resets the passive events and forgets the old camera label", async () => {
    render(<PlayFlow />);
    const allow = await allowBtn();
    await waitFor(() => expect(passive.resetPassive).toHaveBeenCalled());
    const resetsBefore = passive.resetPassive.mock.calls.length;
    vi.mocked(Date.now).mockReturnValue(T0 + ELEVEN_MINUTES);
    api.createSession.mockResolvedValueOnce(laptopSession("s2"));
    fireEvent.click(allow);
    await screen.findByTestId("test-next-btn");
    // The reset runs in the effect after the new session renders: wait for it, don't race it.
    await waitFor(() => expect(passive.resetPassive.mock.calls.length).toBeGreaterThan(resetsBefore));
  });

  it("camera denied: no camera label is recorded", async () => {
    perms.requestCamera.mockResolvedValue("denied");
    render(<PlayFlow />);
    fireEvent.click(await allowBtn());
    await screen.findByTestId("test-next-btn");
    expect(passive.setCameraLabel).not.toHaveBeenCalled();
  });

  it("camera denied: hand over face is skipped and the user can go on without the camera", async () => {
    perms.requestCamera.mockResolvedValue("denied");
    render(<PlayFlow />);
    fireEvent.click(await allowBtn());
    expect((await screen.findByTestId("test-next-btn")).textContent).toContain("Continue without camera");
    const row = screen.getByText("Hand over face").closest("li");
    expect(row?.textContent).toContain("Skipped");
  });

  it("a failed first load shows Try again, which loads a session", async () => {
    api.createSession.mockRejectedValueOnce(new Error("offline"));
    render(<PlayFlow />);
    fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
    expect(((await startBtn()) as HTMLButtonElement).disabled).toBe(false);
    expect(api.createSession).toHaveBeenCalledTimes(2);
  });

  it("Start moves focus to the permission button, which is a separate tap", async () => {
    render(<PlayFlow />);
    const start = await startBtn();
    start.focus();
    fireEvent.click(start);
    const allow = await screen.findByTestId("sensors-allow-btn");
    await waitFor(() => expect(document.activeElement).toBe(allow));
    expect(perms.requestCamera).not.toHaveBeenCalled();
  });

  it("sends the saved passkey's credential_id on POST /sessions, and none when nothing is saved", async () => {
    localStorage.setItem("probatio.credential_id", "cred-1");
    render(<PlayFlow />);
    await startBtn();
    expect(api.createSession).toHaveBeenLastCalledWith(expect.objectContaining({ credential_id: "cred-1" }));
    cleanup();
    localStorage.removeItem("probatio.credential_id");
    render(<PlayFlow />);
    await startBtn();
    expect(api.createSession.mock.lastCall?.[0]).not.toHaveProperty("credential_id");
  });

  it("a fresh session is not renewed on Start", async () => {
    render(<PlayFlow />);
    fireEvent.click(await allowBtn());
    await screen.findByTestId("test-next-btn");
    expect(api.createSession).toHaveBeenCalledTimes(1);
  });

  it("a session older than 10 minutes is renewed on Start", async () => {
    render(<PlayFlow />);
    const start = await allowBtn();
    vi.mocked(Date.now).mockReturnValue(T0 + ELEVEN_MINUTES);
    api.createSession.mockResolvedValueOnce(laptopSession("s2"));
    fireEvent.click(start);
    await screen.findByTestId("test-next-btn");
    expect(api.createSession).toHaveBeenCalledTimes(2);
  });

  it("a failed renewal shows Try again, which brings back a working Start button", async () => {
    render(<PlayFlow />);
    const start = await allowBtn();
    vi.mocked(Date.now).mockReturnValue(T0 + ELEVEN_MINUTES);
    api.createSession.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(start);
    fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));
    const again = (await startBtn()) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    expect(again.textContent).toContain("Start the check");
    fireEvent.click(again);
    expect(((await screen.findByTestId("sensors-allow-btn")) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a plan with no tests left does not promise any", async () => {
    api.createSession.mockResolvedValue({ ...laptopSession(), plan: [] });
    render(<PlayFlow />);
    await startBtn();
    expect(screen.getByText(/A camera check\. We look/)).toBeTruthy();
  });
});
