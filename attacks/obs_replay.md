# OBS virtual-camera replay attack

**Goal:** show that a recorded video sent through a virtual camera fails the camera tests (Light & Move, Hand Over Face), and which signal catches it. It is our own red team; run it only against Probatio.

## What it attacks and what should catch it

| Test | Why a replay fails |
| --- | --- |
| Light & Move | The server picks a new random colour schedule every session. The recorded face reflects an old schedule, so `color_corr` is low and `color_lag_ms` makes no sense. Face size does not match the phone's motion sensor (`size_motion_corr`). |
| Hand Over Face | The server picks the gesture commands at random (2 from the pool). The video shows other gestures, at other times: wrong `gesture_ok`, no `onset_ms` after the prompt. |
| Passive layer | The camera label is "OBS Virtual Camera" → `virtual_camera: true` (weak: the name can be changed). |

**Honest limit:** a *live* face swap or a fully faked client can still pass. The replay is the cheap attack; the point is that it costs more than this.

## Setup (macOS, ~10 min)

1. Install OBS Studio from obsproject.com (version 28 or newer has the virtual camera built in).
2. **Record the source clip:** in OBS add a *Video Capture Device* (your webcam), record ~30 s of a teammate doing Light & Move (phone closer and further) and a few hand-over-face gestures. Save as `analysis/data/replay.mp4` (git-ignored, delete after the event).
3. **Play it as a camera:** remove the webcam source, add a *Media Source* with `replay.mp4`, tick *Loop*.
4. Click **Start Virtual Camera**. macOS may ask to allow the OBS camera extension (System Settings → Privacy & Security); allow it, then restart the browser.
5. Open the app in Chrome, and when it asks for the camera pick **OBS Virtual Camera**.

## Run

1. Calibration mode on the server (`CALIBRATION_MODE=true`), start a session with actor `replay`.
2. Run Light & Move and Hand Over Face with the replay feeding the camera. Do not touch the phone or the keyboard during the camera tests.
3. Repeat 5 times (new session each time).
4. Record per run: `color_corr`, `color_lag_ms`, `size_motion_corr`, `gesture_ok`, `onset_ms`, `virtual_camera`, final humanness and decision.

## Variants for the matrix

- **Renamed device:** some virtual-camera drivers allow a custom name. If the name passes, only the challenge-response features remain; this is the expected result and should be shown honestly.
- **Phone in front of a screen:** play the clip on a monitor and point a real phone camera at it. The camera label is real now; the colour schedule still does not match, and screen moiré/flat lighting usually shows in the face crop.

## Clean up

Stop the virtual camera, delete `replay.mp4` and any recordings with a teammate's face after the event.
