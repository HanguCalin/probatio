// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { fieldOf, PassiveCollector } from "./collector";
import { toPassiveFeatures } from "./index";

let c: PassiveCollector | null = null;
afterEach(() => c?.stop());

function fire(type: string, init: Record<string, unknown>, target: EventTarget = document) {
  const e = new Event(type, { bubbles: true });
  Object.assign(e, init);
  target.dispatchEvent(e);
}

describe("PassiveCollector", () => {
  it("records pointer, key and input events in the contract's raw shapes", () => {
    let now = 0;
    c = new PassiveCollector(() => now);
    c.start();
    const input = document.createElement("input");
    input.setAttribute("data-testid", "ref-input");
    document.body.append(input);

    fire("pointermove", { pointerType: "mouse", clientX: 10, clientY: 20 });
    now = 16;
    fire("pointerdown", { pointerType: "touch", clientX: 11, clientY: 21 });
    fire("keydown", {}, input);
    input.value = "ab";
    fire("input", { inputType: "insertText" }, input);

    expect(c.raw.pointer).toEqual([
      { t: 0, x: 10, y: 20, type: "mouse", event: "move" },
      { t: 16, x: 11, y: 21, type: "touch", event: "down" },
    ]);
    expect(c.raw.keys).toEqual([{ t: 16, event: "down", field: "ref-input" }]);
    expect(c.raw.inputs).toEqual([{ t: 16, field: "ref-input", inputType: "insertText", length: 2 }]);
  });

  it("stop() removes the listeners", () => {
    c = new PassiveCollector(() => 0);
    c.start();
    c.stop();
    fire("pointermove", { pointerType: "mouse", clientX: 1, clientY: 1 });
    expect(c.raw.pointer).toHaveLength(0);
  });

  it("fieldOf prefers data-testid, then name, then id", () => {
    const el = document.createElement("input");
    el.id = "i";
    expect(fieldOf(el)).toBe("i");
    el.name = "n";
    expect(fieldOf(el)).toBe("n");
    el.setAttribute("data-testid", "t");
    expect(fieldOf(el)).toBe("t");
    expect(fieldOf(null)).toBeUndefined();
  });
});

describe("toPassiveFeatures", () => {
  it("keeps exactly the 8 contract keys; non-finite or missing become null", () => {
    const f = toPassiveFeatures({ mouse_event_rate: 60, teleport_ratio: NaN, webdriver: true, extra: 1 });
    expect(Object.keys(f).sort()).toEqual(
      ["botd_bot", "input_mismatch", "mouse_event_rate", "software_renderer", "teleport_ratio", "text_without_keys", "virtual_camera", "webdriver"],
    );
    expect(f).toMatchObject({ mouse_event_rate: 60, teleport_ratio: null, webdriver: true, botd_bot: null });
  });
});
