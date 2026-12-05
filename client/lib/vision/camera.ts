/**
 * Camera helpers for the camera tests. The stream only ever feeds a local <video> element:
 * nothing here records, encodes or uploads video.
 */

/** Opens the camera into `video` and resolves once frames are flowing. Throws if denied or unavailable. */
export async function startCamera(
  video: HTMLVideoElement,
  facingMode: "user" | "environment" = "user",
): Promise<MediaStream> {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error("camera API unavailable");
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  try {
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      await new Promise<void>((resolve) => video.addEventListener("loadeddata", () => resolve(), { once: true }));
    }
    return stream;
  } catch (err) {
    stopCamera(stream, video);
    throw err;
  }
}

/** Stops every track (the camera light goes off) and detaches the stream. Safe with null. */
export function stopCamera(stream: MediaStream | null, video?: HTMLVideoElement | null): void {
  stream?.getTracks().forEach((t) => t.stop());
  if (video && video.srcObject === stream) video.srcObject = null;
}

/**
 * Calls `onFrame(now)` once per new video frame (`now` is on the performance.now() clock).
 * Uses requestVideoFrameCallback where available, otherwise requestAnimationFrame plus a
 * currentTime check so a frame is never processed twice. Returns a stop function.
 */
export function startFrameLoop(video: HTMLVideoElement, onFrame: (now: number) => void): () => void {
  let stopped = false;
  let handle = 0;
  const useVfc = typeof video.requestVideoFrameCallback === "function";
  let lastTime = -1;

  const schedule = () => {
    if (useVfc) {
      handle = video.requestVideoFrameCallback((now) => {
        if (stopped) return;
        onFrame(now);
        schedule();
      });
    } else {
      handle = requestAnimationFrame((now) => {
        if (stopped) return;
        if (video.currentTime !== lastTime) {
          lastTime = video.currentTime;
          onFrame(now);
        }
        schedule();
      });
    }
  };
  schedule();

  return () => {
    stopped = true;
    if (useVfc) video.cancelVideoFrameCallback(handle);
    else cancelAnimationFrame(handle);
  };
}
