import type { PassiveFeatures, TrapFields } from "@/lib/api/types";
import { extractPassiveFeatures } from "@/lib/features/passive.js";
import { trapFields as collectedTrapFields } from "@/lib/traps/store";
import { PassiveCollector } from "./collector";

let collector: PassiveCollector | null = null;

/** Start listening (idempotent). Call once when a page with a check opens. */
export function startPassive(): PassiveCollector {
  if (!collector) {
    collector = new PassiveCollector();
    collector.start();
  }
  return collector;
}

/** After the access gate: the opened camera's label (virtual-camera check). */
export function setCameraLabel(label: string | undefined) {
  collector?.setCameraLabel(label);
}

/** Each session's /signals covers that session only. */
export function resetPassive() {
  collector?.reset();
}

const NULLS: PassiveFeatures = {
  mouse_event_rate: null,
  teleport_ratio: null,
  text_without_keys: null,
  input_mismatch: null,
  software_renderer: null,
  botd_bot: null,
  webdriver: null,
  virtual_camera: null,
};

/** The 8 passive features for /signals (contracts §2), from everything collected so far. */
export function passiveFeatures(): PassiveFeatures {
  if (!collector) return { ...NULLS };
  return toPassiveFeatures(extractPassiveFeatures(collector.raw) as Record<string, unknown>);
}

/** Keeps exactly the contract keys, each a number/boolean or null. */
export function toPassiveFeatures(f: Record<string, unknown>): PassiveFeatures {
  const out = { ...NULLS };
  for (const k of Object.keys(NULLS) as (keyof PassiveFeatures)[]) {
    const v = f[k];
    if ((typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean") (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/** trap_fields for /signals: tripped traps (by trap id) and typed field values (by data-testid). */
export function trapFields(): TrapFields {
  return collectedTrapFields();
}
