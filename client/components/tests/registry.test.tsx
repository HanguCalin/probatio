// @vitest-environment jsdom
// The real registry: every test id loads a component that shows the shared skip button.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session, TestId } from "@/lib/api/types";
import { TEST_COMPONENTS } from "./registry";
import type { TestProps } from "./types";

afterEach(cleanup);
const session: Session = { session_id: "s", nonce: "n", plan: [], traps: [] };

describe("registry", () => {
  it.each(["pursuit", "light_move", "hand_over_face", "mirror_hand"] as TestId[])("%s renders and can be skipped", async (id) => {
    const Test = TEST_COMPONENTS[id] as React.ComponentType<TestProps>;
    const onSkip = vi.fn();
    render(<Test params={{} as never} session={session} device="laptop" reducedMotion={false} onComplete={vi.fn()} onSkip={onSkip} />);
    fireEvent.click(await screen.findByTestId("test-skip-btn", {}, { timeout: 4000 }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});
