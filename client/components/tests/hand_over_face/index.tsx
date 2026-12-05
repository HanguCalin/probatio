"use client";

import type { TestProps } from "../types";
import { Placeholder } from "../Placeholder";

export default function Test({ onSkip }: TestProps<"hand_over_face">) {
  return <Placeholder onSkip={onSkip} />;
}
