import { describe, it, expect } from 'vitest';
import { extractPassiveFeatures } from './passive.js';
import { humanSession, humanPhoneSession, agentSession, smartBotSession } from './synthetic.js';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const FIELDS = [
  'botd_bot',
  'input_mismatch',
  'mouse_event_rate',
  'software_renderer',
  'teleport_ratio',
  'text_without_keys',
  'virtual_camera',
  'webdriver'
];

describe('contract', () => {
  it('returns exactly the contract fields', () => {
    expect(Object.keys(extractPassiveFeatures(humanSession(1))).sort()).toEqual(FIELDS);
  });

  it('never throws on empty or broken input; unknowns are null', () => {
    const f = extractPassiveFeatures(undefined);
    expect(Object.keys(f).sort()).toEqual(FIELDS);
    expect(f.mouse_event_rate).toBeNull();
    expect(f.teleport_ratio).toBeNull();
    expect(f.text_without_keys).toBeNull();
    expect(f.software_renderer).toBeNull();
    expect(f.webdriver).toBeNull();
    expect(f.virtual_camera).toBeNull();
    expect(() => extractPassiveFeatures({ pointer: [null, 5, { t: 'x' }], keys: 'no', inputs: {}, env: null })).not.toThrow();
  });
});

describe('human sessions pass', () => {
  it('laptop human: many move events, no teleports, typed text, clean environment', () => {
    for (const s of SEEDS) {
      const f = extractPassiveFeatures(humanSession(s));
      expect(f.mouse_event_rate).toBeGreaterThan(30);
      expect(f.teleport_ratio).toBe(0);
      expect(f.text_without_keys).toBe(false);
      expect(f.input_mismatch).toBe(false);
      expect(f.software_renderer).toBe(false);
      expect(f.virtual_camera).toBe(false);
    }
  });

  it('phone human: no mouse means null mouse features, not a bot signal', () => {
    const f = extractPassiveFeatures(humanPhoneSession(1));
    expect(f.mouse_event_rate).toBeNull();
    expect(f.teleport_ratio).toBeNull();
    expect(f.input_mismatch).toBe(false);
    expect(f.text_without_keys).toBe(false);
  });
});

describe('browser agent (CDP clicks + fill) is caught', () => {
  it('zero mouse movement, every click teleports, text without keys, headless environment', () => {
    for (const s of SEEDS) {
      const f = extractPassiveFeatures(agentSession(s));
      expect(f.mouse_event_rate).toBe(0);
      expect(f.teleport_ratio).toBe(1);
      expect(f.text_without_keys).toBe(true);
      expect(f.software_renderer).toBe(true);
      expect(f.webdriver).toBe(true);
      expect(f.botd_bot).toBe(true);
    }
  });
});

describe('known limit: the smart bot', () => {
  it('curved mouse paths + real key events + clean environment pass the passive layer', () => {
    // Kept on purpose for the attack matrix: the passive layer only catches naive agents.
    const f = extractPassiveFeatures(smartBotSession(1));
    expect(f.teleport_ratio).toBe(0);
    expect(f.text_without_keys).toBe(false);
    expect(f.mouse_event_rate).toBeGreaterThan(30);
  });
});

describe('individual rules', () => {
  it('paste, drop and autofill do not count as text without keys', () => {
    const base = { pointer: [], keys: [], env: {} };
    for (const inputType of ['insertFromPaste', 'insertFromDrop', 'insertReplacementText', 'deleteContentBackward']) {
      const f = extractPassiveFeatures({ ...base, inputs: [{ t: 100, field: 'ref-input', inputType }] });
      expect(f.text_without_keys).toBe(false);
    }
    const f = extractPassiveFeatures({ ...base, inputs: [{ t: 100, field: 'ref-input', inputType: 'insertText' }] });
    expect(f.text_without_keys).toBe(true);
  });

  it('a key on a different field does not cover typed text', () => {
    const f = extractPassiveFeatures({
      keys: [{ t: 90, event: 'down', field: 'amount-input' }],
      inputs: [{ t: 100, field: 'ref-input', inputType: 'insertText' }]
    });
    expect(f.text_without_keys).toBe(true);
  });

  it('a key event with no field never covers text typed into a named field', () => {
    const f = extractPassiveFeatures({
      keys: [{ t: 95, event: 'down' }],
      inputs: [{ t: 100, field: 'ref-input', inputType: 'insertText' }]
    });
    expect(f.text_without_keys).toBe(true);
  });

  it('desktop with no pointer events at all: mouse features stay null (keyboard-only users are not marked down)', () => {
    const f = extractPassiveFeatures({
      keys: [{ t: 90, event: 'down', field: 'ref-input' }],
      inputs: [{ t: 100, field: 'ref-input', inputType: 'insertText' }],
      env: { mobile: false, touch_points: 0 }
    });
    expect(f.mouse_event_rate).toBeNull();
    expect(f.teleport_ratio).toBeNull();
    expect(f.text_without_keys).toBe(false);
  });

  it('a click reached by one big jump counts as a teleport', () => {
    const moves = [0, 16, 32].map((t, i) => ({ t, x: 10 + i, y: 10, type: 'mouse', event: 'move' }));
    moves.push({ t: 48, x: 600, y: 400, type: 'mouse', event: 'move' });
    const f = extractPassiveFeatures({ pointer: [...moves, { t: 60, x: 600, y: 400, type: 'mouse', event: 'down' }] });
    expect(f.teleport_ratio).toBe(1);
  });

  it('flags software renderers and virtual cameras', () => {
    const f = extractPassiveFeatures({
      env: { webgl_renderer: 'llvmpipe (LLVM 15.0.7, 256 bits)', camera_labels: ['OBS Virtual Camera'] }
    });
    expect(f.software_renderer).toBe(true);
    expect(f.virtual_camera).toBe(true);
    const ok = extractPassiveFeatures({ env: { webgl_renderer: 'ANGLE (NVIDIA GeForce RTX 3060)', camera_labels: ['Integrated Webcam'] } });
    expect(ok.software_renderer).toBe(false);
    expect(ok.virtual_camera).toBe(false);
  });

  it('input mismatch: a "phone" without touch, or a touch phone that only sends mouse events', () => {
    expect(extractPassiveFeatures({ env: { mobile: true, touch_points: 0 } }).input_mismatch).toBe(true);
    const moves = Array.from({ length: 30 }, (_, i) => ({ t: i * 16, x: i, y: i, type: 'mouse', event: 'move' }));
    expect(extractPassiveFeatures({ pointer: moves, env: { mobile: true, touch_points: 5 } }).input_mismatch).toBe(true);
    expect(extractPassiveFeatures({ pointer: moves, env: { mobile: false, touch_points: 0 } }).input_mismatch).toBe(false);
  });
});
