/**
 * Passive layer features: signals collected silently during the whole session.
 * Pure function, no DOM. Calin's collectors record the raw events; this turns them into features.
 *
 * Input
 *   pointer: [{ t, x, y, type: 'mouse'|'touch'|'pen', event: 'move'|'down'|'up' }]
 *            (from pointermove / pointerdown / pointerup; use pointerdown for clicks, so keyboard
 *            activation, which fires 'click' without a pointer, is not mistaken for a teleport)
 *   keys:    [{ t, event: 'down'|'up', field }]          field = data-testid or input name
 *   inputs:  [{ t, field, inputType, length }]           from 'input' events (InputEvent.inputType)
 *            NOTE: `inputs` is not in contracts/README.md yet (proposed); without it
 *            text_without_keys is null.
 *   env:     { webgl_renderer, touch_points, camera_labels: [], mobile?, webdriver?, botd? }
 *            mobile = navigator.userAgentData?.mobile or a UA check; botd = 'bot' | 'notbot'
 *
 * Output (contract fields)
 *   (env.mobile, env.webdriver, env.botd and `inputs` are proposed additions to the contract's raw format.)
 *
 *   mouse_event_rate   mouse move events per second while the mouse moves (gaps capped at 100 ms).
 *                      Hands give ~40–120/s (browser-dependent); agents that click elements directly give ~0.
 *                      null when there are no mouse events at all: touch devices (contract), and on purpose also
 *                      keyboard-only desktop users (screen readers, motor impairments), who must not be marked
 *                      down. Trade-off: an agent using JS .click() with no pointer events is not caught here.
 *   teleport_ratio     share of mouse clicks with no path leading to them (fewer than 3 moves in the
 *                      3 s before, or a last jump > 60 px). null with no mouse clicks.
 *   text_without_keys  true if text was typed into a field with no key event on that field in the
 *                      second before. Paste, drop and autofill/autocorrect do not count. null without inputs.
 *   input_mismatch     true if the device claims to be a phone but has no touch support, or a
 *                      touch phone only ever sends mouse events. Weak evidence.
 *   software_renderer  true for software WebGL renderers (SwiftShader, llvmpipe, …): headless or VM. Weak.
 *   botd_bot           BotD verdict passed through (true/false/null).
 *   webdriver          navigator.webdriver passed through (true/false/null).
 *   virtual_camera     true if a camera label looks like a virtual camera (OBS, ManyCam, …).
 *                      null when labels are empty (before camera permission).
 */

const RATE_GAP_CAP_MS = 100; // count only time while the mouse is moving
const TELEPORT_WINDOW_MS = 3000;
const TELEPORT_MIN_MOVES = 3;
const TELEPORT_MAX_LAST_JUMP_PX = 60;
const KEY_WINDOW_MS = 1000;

// Inputs that legitimately happen without typing.
const NO_KEY_INPUT_TYPES = new Set([
  'insertFromPaste',
  'insertFromDrop',
  'insertFromYank',
  'insertReplacementText', // autofill, spellcheck replacement
  'insertFromPasteAsQuotation',
  'historyUndo',
  'historyRedo'
]);

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|mesa offscreen|virtualbox|vmware svga/i;

// Virtual camera drivers. Phone-as-webcam apps (DroidCam, EpocCam, Camo) are listed too but are
// also used by real people, so this stays weak evidence.
const VIRTUAL_CAMERA = /\bobs\b|obs virtual|virtual cam|virtualcam|manycam|snap camera|xsplit|camtwist|v4l2loopback|dummy|fake|droidcam|epoccam|\bcamo\b|mmhmm|unity video capture|e2esoft/i;

export function extractPassiveFeatures(input, options = {}) {
  const pointer = clean(input && input.pointer, s => Number.isFinite(s.t));
  const keys = clean(input && input.keys, s => Number.isFinite(s.t));
  const inputs = input && Array.isArray(input.inputs) ? clean(input.inputs, s => Number.isFinite(s.t)) : null;
  const env = (input && input.env) || {};

  const mouse = pointer.filter(p => (p.type || 'mouse') === 'mouse');
  const mouseMoves = mouse.filter(p => p.event === 'move');
  const mouseDowns = mouse.filter(p => p.event === 'down');
  const touchEvents = pointer.filter(p => p.type === 'touch');

  const rate = mouseEventRate(mouse, mouseMoves);
  const teleports = teleportRatio(mouseMoves, mouseDowns);
  const textNoKeys = textWithoutKeys(keys, inputs);

  const features = {
    mouse_event_rate: rate === null ? null : round(rate, 1),
    teleport_ratio: teleports === null ? null : round(teleports.ratio, 3),
    text_without_keys: textNoKeys === null ? null : textNoKeys.flagged > 0,
    input_mismatch: inputMismatch(env, mouseMoves.length, touchEvents.length),
    software_renderer: typeof env.webgl_renderer === 'string' && env.webgl_renderer
      ? SOFTWARE_RENDERER.test(env.webgl_renderer)
      : null,
    botd_bot: env.botd === 'bot' || env.botd === true ? true : env.botd === 'notbot' || env.botd === false ? false : null,
    webdriver: typeof env.webdriver === 'boolean' ? env.webdriver : null,
    virtual_camera: Array.isArray(env.camera_labels) && env.camera_labels.some(l => typeof l === 'string' && l.trim())
      ? env.camera_labels.some(l => typeof l === 'string' && VIRTUAL_CAMERA.test(l))
      : null
  };

  if (!options.diagnostics) return features;
  return {
    ...features,
    mouse_moves: mouseMoves.length,
    mouse_clicks: mouseDowns.length,
    teleport_clicks: teleports ? teleports.count : 0,
    touch_events: touchEvents.length,
    fields_typed_without_keys: textNoKeys ? textNoKeys.fields : []
  };
}

/* ------------------------------------------------------------------------- */

function clean(arr, ok) {
  if (!Array.isArray(arr)) return [];
  return arr.filter(s => s && typeof s === 'object' && ok(s)).sort((a, b) => a.t - b.t);
}

function mouseEventRate(mouse, moves) {
  if (mouse.length === 0) return null;
  if (moves.length < 2) return 0;
  let active = 0;
  for (let i = 1; i < mouse.length; i++) active += Math.min(RATE_GAP_CAP_MS, mouse[i].t - mouse[i - 1].t);
  if (active <= 0) return 0;
  return (moves.length / active) * 1000;
}

function teleportRatio(moves, downs) {
  if (downs.length === 0) return null;
  let count = 0;
  let j = 0;
  for (const d of downs) {
    while (j < moves.length && moves[j].t <= d.t) j++;
    // moves[0..j-1] happened at or before the click
    let n = 0;
    for (let k = j - 1; k >= 0 && d.t - moves[k].t <= TELEPORT_WINDOW_MS; k--) n++;
    let teleport = n < TELEPORT_MIN_MOVES;
    if (!teleport && Number.isFinite(d.x) && Number.isFinite(d.y)) {
      const last = moves[j - 1];
      const before = moves[j - 2];
      const jump = Math.hypot(last.x - before.x, last.y - before.y);
      const gap = Math.hypot(d.x - last.x, d.y - last.y);
      if (jump > TELEPORT_MAX_LAST_JUMP_PX || gap > TELEPORT_MAX_LAST_JUMP_PX) teleport = true;
    }
    if (teleport) count++;
  }
  return { ratio: count / downs.length, count };
}

function textWithoutKeys(keys, inputs) {
  if (inputs === null || inputs.length === 0) return null;
  const downs = keys.filter(k => k.event === 'down');
  const fields = new Set();
  let flagged = 0;
  for (const ev of inputs) {
    if (NO_KEY_INPUT_TYPES.has(ev.inputType)) continue;
    if (typeof ev.inputType === 'string' && ev.inputType.startsWith('delete')) continue;
    // A key only covers input in the same field (a key with no field never covers a named field).
    const typed = downs.some(k => k.field === ev.field && ev.t - k.t >= 0 && ev.t - k.t <= KEY_WINDOW_MS);
    if (!typed) {
      flagged++;
      if (ev.field !== undefined) fields.add(ev.field);
    }
  }
  return { flagged, fields: [...fields] };
}

function inputMismatch(env, mouseMoves, touchEvents) {
  const mobile = env.mobile === true;
  const touchPoints = Number.isFinite(env.touch_points) ? env.touch_points : null;
  if (mobile && touchPoints === 0) return true;
  if (mobile && mouseMoves > 20 && touchEvents === 0) return true;
  if (!mobile && touchPoints === 0 && touchEvents > 0) return true;
  if (env.mobile === undefined && touchPoints === null) return null;
  return false;
}

function round(v, digits) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
