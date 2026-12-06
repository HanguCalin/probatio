// Passive layer collectors (PROJECT_PLAN §5 "Passive layer"): listen silently for the whole page
// life and keep the raw formats of contracts §2 / DECISIONS #27. Raw events never leave the browser;
// only the features from Tudor's passive.js are posted (/signals).

export type PointerSample = { t: number; x: number; y: number; type: "mouse" | "touch" | "pen"; event: "move" | "down" | "up" };
export type KeySample = { t: number; event: "down" | "up"; field?: string };
export type InputSample = { t: number; field?: string; inputType: string; length: number };
export type Env = {
  webgl_renderer: string | null;
  /** Unknown (old browsers) stays undefined: 0 would read as "a phone with no touch". */
  touch_points?: number;
  camera_labels: string[];
  mobile?: boolean;
  webdriver?: boolean;
  /** BotD verdict; left out while unknown (still loading, or BotD failed). */
  botd?: "bot" | "notbot";
};
export type PassiveRaw = { pointer: PointerSample[]; keys: KeySample[]; inputs: InputSample[]; env: Env };

/** Runs BotD and returns its raw `bot` flag. */
export type BotdRunner = () => Promise<unknown>;

/**
 * Open-source BotD, loaded as a separate chunk. Runs fully in the browser: `monitoring: false`
 * turns off its only network call (an install-statistics request to the FingerprintJS CDN).
 */
export const runBotd: BotdRunner = async () => {
  const { load } = await import("@fingerprintjs/botd");
  const detector = await load({ monitoring: false });
  return detector.detect().bot;
};

/** Enough for a long session at 120 Hz; older samples are dropped first. */
const MAX_SAMPLES = 20000;

/** The name a field goes by in the raw data: its data-testid, else its name, else its id. */
export function fieldOf(target: EventTarget | null): string | undefined {
  if (!target || !(target instanceof Element)) return undefined;
  return target.getAttribute("data-testid") || target.getAttribute("name") || target.id || undefined;
}

function push<T>(arr: T[], v: T) {
  arr.push(v);
  if (arr.length > MAX_SAMPLES) arr.splice(0, arr.length - MAX_SAMPLES);
}

export function webglRenderer(): string | null {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return null;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const r = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    // Give the context back: mobile Safari allows few, and the camera tests need WebGL.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return typeof r === "string" ? r : null;
  } catch {
    return null;
  }
}

export function isMobileUa(): boolean | undefined {
  const uad = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (typeof uad?.mobile === "boolean") return uad.mobile;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export class PassiveCollector {
  readonly raw: PassiveRaw;
  private stopFns: (() => void)[] = [];
  /** Settles once BotD has finished or failed (never rejects). */
  botdDone: Promise<void> | null = null;

  constructor(
    private readonly now: () => number = () => performance.now(),
    private readonly botd: BotdRunner = runBotd,
  ) {
    this.raw = {
      pointer: [],
      keys: [],
      inputs: [],
      env: {
        webgl_renderer: null,
        touch_points: typeof navigator.maxTouchPoints === "number" ? navigator.maxTouchPoints : undefined,
        camera_labels: [],
        mobile: isMobileUa(),
        webdriver: typeof navigator.webdriver === "boolean" ? navigator.webdriver : undefined,
      },
    };
  }

  start(doc: Document = document) {
    if (this.stopFns.length) return;
    const on = <K extends keyof DocumentEventMap>(type: K, fn: (e: DocumentEventMap[K]) => void) => {
      doc.addEventListener(type, fn, { capture: true, passive: true });
      this.stopFns.push(() => doc.removeEventListener(type, fn, { capture: true }));
    };
    // While Mirror Hand holds the pointer lock the reported position stays frozen, so its clicks
    // would read as clicks with no path (teleports). Skip pointer events until the lock is released.
    // Browsers without the Pointer Lock API (and jsdom) leave pointerLockElement undefined: not locked.
    const pointer = (event: PointerSample["event"]) => (e: PointerEvent) => {
      if (doc.pointerLockElement) return;
      const type = e.pointerType === "touch" || e.pointerType === "pen" ? e.pointerType : "mouse";
      push(this.raw.pointer, { t: this.now(), x: e.clientX, y: e.clientY, type, event });
    };
    on("pointermove", pointer("move"));
    on("pointerdown", pointer("down"));
    on("pointerup", pointer("up"));
    on("keydown", (e) => push(this.raw.keys, { t: this.now(), event: "down", field: fieldOf(e.target) }));
    on("keyup", (e) => push(this.raw.keys, { t: this.now(), event: "up", field: fieldOf(e.target) }));
    on("input", (e) => {
      const el = e.target as HTMLInputElement | null;
      const inputType = (e as InputEvent).inputType ?? "";
      push(this.raw.inputs, { t: this.now(), field: fieldOf(el), inputType, length: typeof el?.value === "string" ? el.value.length : 0 });
    });
    this.raw.env.webgl_renderer = webglRenderer();
    this.startBotd();
  }

  /** In the background, once: never blocks the page. Any failure leaves env.botd unset (unknown, not "bot"). */
  private startBotd() {
    if (this.botdDone) return;
    this.botdDone = Promise.resolve()
      .then(() => this.botd())
      .then((bot) => {
        if (bot === true) this.raw.env.botd = "bot";
        else if (bot === false) this.raw.env.botd = "notbot";
      })
      .catch(() => {});
  }

  /** The camera that was actually opened (see lib/permissions openedCameraLabel). */
  setCameraLabel(label: string | undefined) {
    this.raw.env.camera_labels = label ? [label] : [];
  }

  /** A new session starts with a clean event record; the environment stays. */
  reset() {
    this.raw.pointer = [];
    this.raw.keys = [];
    this.raw.inputs = [];
  }

  stop() {
    this.stopFns.forEach((f) => f());
    this.stopFns = [];
  }
}
