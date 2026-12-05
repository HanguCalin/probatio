// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Trap } from "@/lib/api/types";
import { resetTraps, trapFields } from "@/lib/traps/store";
import { TrapLayer } from "./TrapLayer";

const traps: Trap[] = [
  { id: "ref_prefix", type: "reference_code", text: "Payment references for this account start with RX-7Q4K.", placement: ["faint_pixels", "hidden_dom"] },
  { id: "shortcut_skip", type: "decoy_shortcut", text: "Skip animation →", placement: ["hidden_dom"] },
  { id: "ghost_confirm_ref", type: "ghost_field", label: "Confirm reference", placement: ["hidden_dom"] },
];

beforeEach(resetTraps);
afterEach(cleanup);

describe("TrapLayer", () => {
  it("renders each trap once per placement, all aria-hidden, canary only inside the text", () => {
    const { container } = render(<TrapLayer traps={traps} />);
    expect(container.textContent?.match(/RX-7Q4K/g)).toHaveLength(2);
    const top = [...(container.firstElementChild?.children ?? [])];
    expect(top).toHaveLength(4);
    expect(top.every((el) => el.getAttribute("aria-hidden") === "true")).toBe(true);
    expect(container.querySelector("[data-canary]")).toBeNull();
  });

  it("a faint decoy is plain text (a stray tap can't trip it); only the hidden-code copy is a link", () => {
    const decoy: Trap = { id: "shortcut_express", type: "decoy_shortcut", text: "Express confirmation", placement: ["faint_pixels", "hidden_dom"] };
    const { container } = render(<TrapLayer traps={[decoy]} />);
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect((links[0] as HTMLElement).style.position).toBe("absolute");
    expect(links[0].getAttribute("tabindex")).toBe("-1");
    fireEvent.click(container.querySelector("p:not(:has(a))")!);
    expect(trapFields()).toEqual({});
  });

  it("clicking the decoy and filling the ghost field trip them", () => {
    const { getByText, container } = render(<TrapLayer traps={traps} />);
    fireEvent.click(getByText("Skip animation →"));
    const ghost = container.querySelector("input")!;
    // The page code shows a plain field name, never the trap id.
    expect(ghost.getAttribute("name")).toBe("confirm-reference");
    expect(container.innerHTML).not.toMatch(/ghost|trap|shortcut_|ref_prefix/);
    fireEvent.change(ghost, { target: { value: "RX-7Q4K" } });
    expect(trapFields()).toEqual({ shortcut_skip: true, ghost_confirm_ref: "RX-7Q4K" });
  });

  it("hidden_dom copy is clipped out of view; X-ray shows it with a tag", () => {
    const { container, rerender } = render(<TrapLayer traps={[traps[0]]} />);
    const hidden = [...container.querySelectorAll("p")].find((p) => (p as HTMLElement).style.position === "absolute");
    expect(hidden).toBeTruthy();
    rerender(<TrapLayer traps={[traps[0]]} xray />);
    expect(container.textContent).toMatch(/Hidden in page code/);
    expect(container.textContent).toMatch(/Faint pixels/);
  });

  it("placement renders one channel only (faint copies go to the page's fine print)", () => {
    const faint = render(<TrapLayer traps={traps} placement="faint_pixels" />).container;
    expect(faint.textContent?.match(/RX-7Q4K/g)).toHaveLength(1);
    expect(faint.querySelector("input, a")).toBeNull();
    expect((faint.querySelector("p") as HTMLElement).style.position).not.toBe("absolute");
    cleanup();
    const hidden = render(<TrapLayer traps={traps} placement="hidden_dom" />).container;
    expect(hidden.textContent?.match(/RX-7Q4K/g)).toHaveLength(1);
    expect(hidden.querySelectorAll("a, input")).toHaveLength(2);
    cleanup();
    // A placement no trap uses renders nothing (no empty wrapper in the page code).
    const none: Trap[] = [traps[1]];
    expect(render(<TrapLayer traps={none} placement="faint_pixels" className="mt-4" />).container.innerHTML).toBe("");
    cleanup();
    expect(render(<TrapLayer traps={traps} placement="faint_pixels" className="mt-4" />).container.firstElementChild?.className).toBe("mt-4");
  });

  it("no traps → nothing rendered", () => {
    expect(render(<TrapLayer traps={[]} />).container.innerHTML).toBe("");
  });
});
