"use client";

import type { TestProps } from "../types";
import { Placeholder } from "../Placeholder";

export default function Test({ onSkip }: TestProps<"mirror_hand">) {
  return <Placeholder onSkip={onSkip} />;
}
