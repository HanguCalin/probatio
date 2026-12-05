import type { Device } from "./api/types";

export type Access = "idle" | "asking" | "granted" | "denied" | "unavailable";

type MotionPermissionApi = { requestPermission?: () => Promise<"granted" | "denied" | "prompt"> };

/**
 * Motion sensors. On iOS this MUST be the first call inside the tap handler,
 * before any await, or Safari rejects it as not user-initiated.
 * `afterPrompt`: where there is no motion prompt (Android, desktop), the sensor is only probed once
 * this settles (pass the camera request), so an open camera prompt can't make the probe time out.
 */
export function requestMotion(afterPrompt: Promise<unknown> = Promise.resolve()): Promise<Access> {
  if (typeof window === "undefined" || !("DeviceMotionEvent" in window)) return Promise.resolve("unavailable");
  const api = window.DeviceMotionEvent as unknown as MotionPermissionApi;
  if (typeof api.requestPermission === "function") {
    // iOS answers granted/denied. Chromium also has this API and may answer "prompt"
    // (nothing decided): then fall back to checking whether the sensor reports data.
    return api
      .requestPermission()
      .then((r) => (r === "granted" ? "granted" : r === "denied" ? "denied" : probeAfter(afterPrompt)))
      .catch(() => probeAfter(afterPrompt));
  }
  return probeAfter(afterPrompt);
}

function probeAfter(afterPrompt: Promise<unknown>): Promise<Access> {
  return afterPrompt.then(() => probeMotion(), () => probeMotion());
}

/** Android and desktop need no prompt; check that the sensor actually reports data. */
function probeMotion(timeoutMs = 1200): Promise<Access> {
  return new Promise((resolve) => {
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (a && (a.x !== null || a.y !== null || a.z !== null)) finish("granted");
    };
    const timer = window.setTimeout(() => finish("unavailable"), timeoutMs);
    function finish(result: Access) {
      window.clearTimeout(timer);
      window.removeEventListener("devicemotion", onMotion);
      resolve(result);
    }
    window.addEventListener("devicemotion", onMotion);
  });
}

let openedLabel: string | undefined;

/**
 * The label of the camera the access gate actually opened (empty before that). Only this one goes into
 * the virtual-camera check: listing every device would flag a person on a laptop that merely has
 * OBS installed (the replay demo machine).
 */
export function openedCameraLabel(): string | undefined {
  return openedLabel;
}

/** Front camera. Opens and immediately closes the stream: tests reopen it when they start. */
export async function requestCamera(): Promise<Access> {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return "unavailable";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
    openedLabel = stream.getVideoTracks()[0]?.label || undefined;
    stream.getTracks().forEach((t) => t.stop());
    return "granted";
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    return name === "NotFoundError" || name === "OverconstrainedError" ? "unavailable" : "denied";
  }
}

export function detectDevice(): Device {
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  return coarse && navigator.maxTouchPoints > 0 ? "phone" : "laptop";
}

/**
 * Why `requestCamera` answered "unavailable", for the help text. In-app browsers (QR scanners, social apps)
 * often have no camera API at all: that needs a different fix from a device without a camera.
 */
export function cameraUnavailableReason(): "insecure" | "no_api" | "no_camera" {
  if (!window.isSecureContext) return "insecure";
  if (!navigator.mediaDevices?.getUserMedia) return "no_api";
  return "no_camera";
}
