// Motion-Noise Pursuit: from the recorded stream and pointer trace to the contract features (contracts §2).

import { FEATURE_KEYS, completeFeatures } from "@/components/tests/types";
import type { TestFeatures } from "@/lib/api/types";
import { extractPursuitFeatures } from "@/lib/features/pursuit.js";
import { buildTarget, type FrameRecord, type PathPoint, type PointerSample } from "./stream";

/** The four pursuit features, or null when any of them cannot be computed (e.g. the user never touched). */
export function pursuitFeatures(
  frames: readonly FrameRecord[],
  path: readonly PathPoint[],
  pointer: readonly PointerSample[],
): TestFeatures | null {
  const target = buildTarget(frames, path);
  const f: Record<string, unknown> = extractPursuitFeatures({ pointer: [...pointer], target });
  return completeFeatures(f, FEATURE_KEYS.pursuit) ? f : null;
}
