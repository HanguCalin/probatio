import type { PassiveFeatures, TrapFields } from "@/lib/api/types";

/** Passive features for /signals. Stub until the collectors land: every feature unknown (null). */
export function passiveFeatures(): PassiveFeatures {
  return {
    mouse_event_rate: null,
    teleport_ratio: null,
    text_without_keys: null,
    input_mismatch: null,
    software_renderer: null,
    botd_bot: null,
    webdriver: null,
    virtual_camera: null,
  };
}

/** trap_fields for /signals. Stub until trap rendering lands. */
export function trapFields(): TrapFields {
  return {};
}
