import { describe, expect, it, vi } from "vitest";
import { b64urlToBytes, bytesToB64url, creationOptions, requestOptions } from "./passkey";

describe("base64url", () => {
  it("round-trips bytes that need - and _ and no padding", () => {
    const bytes = new Uint8Array([0xfb, 0xff, 0xbf, 0x00, 0x01]);
    const s = bytesToB64url(bytes);
    expect(s).not.toMatch(/[+/=]/);
    expect(Array.from(b64urlToBytes(s))).toEqual(Array.from(bytes));
  });
  it("decodes a known value", () => {
    expect(new TextDecoder().decode(b64urlToBytes("aGVsbG8"))).toBe("hello");
  });
});

describe("WebAuthn options", () => {
  it("create: challenge, user.id and excludeCredentials become bytes", () => {
    const o = creationOptions({
      challenge: "aGVsbG8",
      rp: { id: "example.com", name: "x" },
      user: { id: "AQID", name: "u", displayName: "u" },
      excludeCredentials: [{ id: "BAU", type: "public-key" }],
    });
    expect(Array.from(new Uint8Array(o.challenge as ArrayBuffer))).toEqual([104, 101, 108, 108, 111]);
    expect(Array.from(o.user.id as Uint8Array)).toEqual([1, 2, 3]);
    expect(Array.from(o.excludeCredentials![0].id as Uint8Array)).toEqual([4, 5]);
    expect(o.rp.id).toBe("example.com");
  });
  it("get: allowCredentials ids become bytes; a missing list stays undefined", () => {
    expect(Array.from(requestOptions({ challenge: "AQ", allowCredentials: [{ id: "AQID", type: "public-key" }] }).allowCredentials![0].id as Uint8Array)).toEqual([1, 2, 3]);
    expect(requestOptions({ challenge: "AQ" }).allowCredentials).toBeUndefined();
  });
});

describe("saved credential (localStorage)", () => {
  it("round-trips, and private mode (storage throws) degrades to nothing saved", async () => {
    const { saveCredential, savedCredential } = await import("./passkey");
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(savedCredential()).toBeUndefined();
    saveCredential("c1");
    expect(savedCredential()).toBe("c1");
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } });
    expect(() => saveCredential("c2")).not.toThrow();
    expect(savedCredential()).toBeUndefined();
    vi.unstubAllGlobals();
  });
});
