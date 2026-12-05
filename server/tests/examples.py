"""Example feature JSON (contracts §2). Replace/extend with Tudor's example files once they land."""

HUMAN = {
    "pursuit": {"lag_ms": 182, "overshoot": 0.14, "corrections": 11, "err_var": 0.32},
    "mirror_hand": {"learning_rate": 0.35, "aftereffect": 0.22},
    "light_move": {"color_corr": 0.78, "color_lag_ms": 140, "size_motion_corr": 0.71},
    "hand_over_face": {"onset_ms": 640, "gesture_ok": True, "overlap": 0.46, "landmark_glitch": False},
}
HUMAN_PASSIVE = {
    "mouse_event_rate": 62, "teleport_ratio": 0.0, "text_without_keys": False, "input_mismatch": False,
    "software_renderer": False, "botd_bot": False, "webdriver": False, "virtual_camera": False,
}

BOT = {
    "pursuit": {"lag_ms": 8, "overshoot": 0.0, "corrections": 0, "err_var": 0.01},
    "mirror_hand": {"learning_rate": 1.0, "aftereffect": 0.0},
    "light_move": {"color_corr": 0.05, "color_lag_ms": 0, "size_motion_corr": 0.02},
    "hand_over_face": {"onset_ms": 40, "gesture_ok": False, "overlap": 0.0, "landmark_glitch": True},
}
BOT_PASSIVE = {
    "mouse_event_rate": 2, "teleport_ratio": 1.0, "text_without_keys": True, "input_mismatch": False,
    "software_renderer": True, "botd_bot": True, "webdriver": True, "virtual_camera": False,
}

# A browser-use style agent: clean environment flags, but robotic behaviour and no live tests.
AGENT_PASSIVE = {
    "mouse_event_rate": 3, "teleport_ratio": 0.9, "text_without_keys": True, "input_mismatch": False,
    "software_renderer": False, "botd_bot": False, "webdriver": False, "virtual_camera": False,
}
