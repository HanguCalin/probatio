// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
const realScrollIntoView = Element.prototype.scrollIntoView;
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (realScrollIntoView) Element.prototype.scrollIntoView = realScrollIntoView;
  else delete (Element.prototype as Partial<Element>).scrollIntoView;
  api.createSession.mockReset();
});

describe("PlayFlow", () => {
  it("the logo links to / on the intro", async () => {
    render(<PlayFlow />);
    await startBtn();
    const logo = within(screen.getByRole("banner")).getByRole("link", { name: "Probatio" });
    expect(logo.getAttribute("href")).toBe("/");
  });

  it("the logo links to / on the load-error screen", async () => {
    api.createSession.mockRejectedValueOnce(new Error("offline"));
    render(<PlayFlow />);
    await screen.findByRole("button", { name: /Try again/ });
    const logo = within(screen.getByRole("banner")).getByRole("link", { name: "Probatio" });
    expect(logo.getAttribute("href")).toBe("/");
  });

  it("the sign band heading is the gate name alone; the number and the arrow are signage", async () => {
    render(<PlayFlow />);
    await startBtn();
    const heading = screen.getByRole("heading", { level: 1, name: "Camera" });
    const band = heading.closest("section")!;
    // The number tile stays visible but is out of the heading's name; the position is read out after it.
    const tile = within(heading).getByText("1");
    expect(tile.getAttribute("aria-hidden")).toBe("true");
    expect(within(band).getByText("Gate 1 of 4").className).toContain("sr-only");
    // The closing arrow can't read as a control: hidden from assistive tech, not focusable, inert to the pointer.
    const arrow = band.querySelector(":scope > div > svg")!;
    expect(arrow.getAttribute("aria-hidden")).toBe("true");
    expect(arrow.getAttribute("class")).toContain("pointer-events-none");
    expect(arrow.closest("button, a, [tabindex], [role=button]")).toBeNull();
    expect(within(band).queryByRole("button")).toBeNull();
    expect(within(band).queryByRole("link")).toBeNull();
  });

  it("the band's read-out position follows the gate", async () => {
    render(<PlayFlow />);
    fireEvent.click(await allowBtn());
    fireEvent.click(await screen.findByTestId("test-next-btn"));
    const heading = await screen.findByRole("heading", { level: 1, name: "Follow the shape" });
    expect(within(heading.closest("section")!).getByText("Gate 2 of 4").className).toContain("sr-only");
    expect(screen.queryByText("Gate 1 of 4")).toBeNull();
  });

  /** jsdom has no layout: make the action bar sticky (phones) or static (lg:) and give it a height. */
  function fakeBar(position: "sticky" | "static", height: number) {
    const real = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
      const style = real(el, pseudo);
      return el instanceof HTMLElement && el.classList.contains("sticky") ? ({ ...style, position } as CSSStyleDeclaration) : style;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(height);
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    return scrolled;
  }

  it("phones, camera blocked: the result is scrolled clear of the sticky bar, once per answer", async () => {
    const scrolled = fakeBar("sticky", 170);
    perms.requestCamera.mockResolvedValue("denied");
    render(<PlayFlow />);
    fireEvent.click(await allowBtn());
    await screen.findByText("Continue without camera");
    const status = screen.getByRole("status");
    await waitFor(() => expect(scrolled).toEqual([status]));
    expect(status.style.scrollMarginBottom).toBe("170px");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    // A re-render with the same answer doesn't pull the page back; a new answer (Try again) does.
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(scrolled).toEqual([status, status]));
  });

  it("phones, camera allowed: the result is scrolled clear of the sticky bar too", async () => {
    const scrolled = fakeBar("sticky", 102);
    render(<PlayFlow />);
    fireEvent.click(await allowBtn());
    await screen.findByTestId("test-next-btn");
    await waitFor(() => expect(scrolled).toEqual([screen.getByRole("status")]));
  });

  it("desktop (bar not sticky): no scroll margin and no scrolling", async () => {
    const scrolled = fakeBar("static", 120);
    render(<PlayFlow />);
    fireEvent.click(await allowBtn());
    await screen.findByTestId("test-next-btn");
    expect(screen.getByRole("status").style.scrollMarginBottom).toBe("");
    expect(scrolled).toEqual([]);
  });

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
