"use client";

import type { TestProps } from "../types";
import { Placeholder } from "../Placeholder";

export default function Test({ onSkip }: TestProps<"pursuit">) {
  return <Placeholder onSkip={onSkip} />;
}
