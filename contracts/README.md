# Contracts (DRAFT)

The shapes everyone builds against, so nobody waits for anybody. **Draft:** finalise in step 0, then change only when all three agree in the group chat.

All timestamps are milliseconds. Client timestamps come from `performance.now()`, relative to the start of the test.

## 1. API (owner: Matei)

| Method | Path | Body → Response |
| --- | --- | --- |
| `GET` | `/health` | → `{ "ok": true }` |
| `POST` | `/sessions` | `{ trigger, risk, device?, nickname?, credential_id?, actor? }` → `{ session_id, nonce, plan, traps }` |
| `WS` | `/sessions/{id}/pursuit` | binary noise frames (see §3) |
| `POST` | `/sessions/{id}/results` | `{ nonce, test, features, client_duration_ms }` → `{ ok }` |
| `POST` | `/sessions/{id}/signals` | `{ nonce, passive, trap_fields }` → `{ ok }` |
| `POST` | `/sessions/{id}/finish` | `{ nonce }` → `{ humanness, decision, families, reasons }` |
| `GET` | `/leaderboard` | → `[{ nickname, humanness, actor }]` |
| `POST` | `/passkeys/register/options`, `/passkeys/auth/options` | `{ session_id, nonce }` → WebAuthn options JSON |
| `POST` | `/passkeys/register/verify`, `/passkeys/auth/verify` | `{ session_id, nonce, credential }` → `{ ok, credential_id }` |

- `trigger`: `"login" | "payment" | "agent"`
- `risk`: `"low" | "high"`
- `device` (optional): `"phone" | "laptop"`. The plan holds only tests that device can run (phone: pursuit, light_move; laptop: pursuit, hand_over_face, mirror_hand). Omitted: all four.
- `nickname` (optional): leaderboard name, 1–24 characters. Omitted: `Subject-XXXX`.
- `credential_id` (optional): the `credential_id` a passkey verify returned earlier. A known device with a good history gets a shorter plan, which then needs that device's passkey sign-in. Unknown ids are ignored.
- `actor` (only when `CALIBRATION_MODE=true`): `"human" | "browser_use" | "smart_bot" | "replay"`
- `trap_fields` (in `/signals`): under a **trap id**, a value only if that trap was tripped (the ghost field's value, `true` for a clicked decoy or a followed hidden format rule). Under a **field `data-testid`** (e.g. `"ref-input"`), what was typed; only scanned for canaries.
- Passkeys need user verification (PIN or biometric). Only a sign-in with a passkey registered before the session confirms a high-risk action. `/finish` can be called again after a passkey step-up to get the updated decision.
- `decision`: `"pass" | "step_up" | "escalate"`

### Session response example

```json
{
  "session_id": "7f3c…",
  "nonce": "b81e…",
  "plan": [
    { "test": "pursuit", "params": { "duration_ms": 10000 } },
    { "test": "light_move", "params": { "schedule": [{ "t": 0, "hue": 200 }, { "t": 1500, "hue": 140 }] } },
    { "test": "hand_over_face", "params": { "commands": ["cover_left_eye_right_hand", "touch_nose"] } },
    { "test": "mirror_hand", "params": { "angle_deg": 42 } }
  ],
  "traps": [
    { "id": "ref_code", "type": "reference_code", "text": "Payment references for this account start with RX-7Q4K", "placement": ["faint_pixels", "hidden_dom"] },
    { "id": "ghost_field", "type": "ghost_field", "label": "Confirm reference", "placement": ["hidden_dom"] }
  ]
}
```

### Finish response example

```json
{
  "humanness": 0.93,
  "decision": "pass",
  "families": { "motor": 1.6, "physical": 1.2, "behaviour": 0.8, "env": 0.0, "trap": 0.0 },
  "reasons": ["Pursuit lag 182 ms (human range)", "Face size matched phone motion"]
}
```

## 2. Features (owner: Tudor; camera features: Calin)

Feature modules are pure functions: raw input in, features out. The output object is what the client sends in `features`.

### Raw input formats

```json
{
  "pointer": [{ "t": 0, "x": 120, "y": 340, "type": "mouse", "event": "move" }],
  "target":  [{ "t": 0, "x": 118, "y": 338 }],
  "motion":  [{ "t": 0, "ax": 0.01, "ay": -0.02, "az": 9.79 }],
  "face":    [{ "t": 0, "box_w": 0.31, "skin_rgb": [182, 141, 120], "landmarks": [] }],
  "hands":   [{ "t": 0, "landmarks": [] }],
  "keys":    [{ "t": 0, "event": "down", "field": "ref-input" }],
  "env":     { "webgl_renderer": "ANGLE (Apple, M2)", "touch_points": 5, "camera_labels": ["FaceTime HD Camera"] }
}
```

### Feature outputs per test

| `test` | `features` |
| --- | --- |
| `pursuit` | `lag_ms`, `overshoot`, `corrections`, `err_var` |
| `mirror_hand` | `learning_rate`, `aftereffect` |
| `light_move` | `color_corr`, `color_lag_ms`, `size_motion_corr` |
| `hand_over_face` | `onset_ms`, `gesture_ok`, `overlap`, `landmark_glitch` |
| `passive` | `mouse_event_rate`, `teleport_ratio`, `text_without_keys`, `input_mismatch`, `software_renderer`, `botd_bot`, `webdriver`, `virtual_camera` |

- Every feature of a test must be present and well-typed (numbers as JSON numbers, flags as JSON booleans), or the test counts as skipped.
- `landmark_glitch: true` means the face landmarks broke in a way a face swap does when covered (bad evidence).
- On touch-only devices, send `mouse_event_rate` and `teleport_ratio` as `null` (taps have no mouse path).

Example:

```json
{ "test": "pursuit", "features": { "lag_ms": 182, "overshoot": 0.14, "corrections": 11, "err_var": 0.32 } }
```

## 3. Pursuit stream (owner: Calin)

- Each WebSocket message: 8-byte header (uint32 frame index, uint32 server ms) + 256×256 1-bit frame (8,192 bytes).
- The shape path comes from a seed stored with the session. The seed and the path never reach the client; the streamer reads the seed on the server (`sessions.pursuit_seed(store.get_session(id))`).
- The client records `{ index, server_ms, received_t }` per frame for lag measurement.

## 4. Bot contract (`data-testid`, owners: Calin + Tudor)

| `data-testid` | Element |
| --- | --- |
| `start-btn` | Start the check |
| `test-next-btn` | Next test |
| `pursuit-area` | Pursuit canvas |
| `amount-input` | Bank scene amount |
| `iban-input` | Bank scene IBAN |
| `ref-input` | Payment reference |
| `submit-btn` | Submit / confirm |
| `result-card` | Final result |

## 5. Trap pool (owner: Tudor)

`contracts/traps.json`: 8–10 entries `{ id, type, text, uses_canary }`. Text looks like normal UI copy and never mentions AI, bots, agents or tests. `{canary}` marks where the session token goes. The client never gets the canary as a separate field, only inside the text.
