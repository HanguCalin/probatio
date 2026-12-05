// WebAuthn helper for the passkey routes (contracts §1). The server sends options as JSON with
// base64url strings where WebAuthn wants bytes; the credential goes back as JSON the same way.
import { passkeyOptions, passkeyVerify, type PasskeyKind } from "@/lib/api/client";
import type { PasskeyVerifyResponse, Session } from "@/lib/api/types";

export function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64url(buf: ArrayBuffer | ArrayBufferView): string {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

type Json = Record<string, unknown>;
const creds = (list: unknown) =>
  Array.isArray(list) ? list.map((c: Json) => ({ ...c, id: b64urlToBytes(String(c.id)) }) as unknown as PublicKeyCredentialDescriptor) : undefined;

/** Server options JSON → `navigator.credentials.create` options. */
export function creationOptions(o: Json): PublicKeyCredentialCreationOptions {
  const user = o.user as Json;
  return {
    ...(o as object),
    challenge: b64urlToBytes(String(o.challenge)),
    user: { ...(user as object), id: b64urlToBytes(String(user.id)) } as unknown as PublicKeyCredentialUserEntity,
    excludeCredentials: creds(o.excludeCredentials),
  } as unknown as PublicKeyCredentialCreationOptions;
}

/** Server options JSON → `navigator.credentials.get` options. */
export function requestOptions(o: Json): PublicKeyCredentialRequestOptions {
  return {
    ...(o as object),
    challenge: b64urlToBytes(String(o.challenge)),
    allowCredentials: creds(o.allowCredentials),
  } as unknown as PublicKeyCredentialRequestOptions;
}

/** A credential from WebAuthn → the JSON the verify routes take (py_webauthn's shape). */
export function credentialToJson(c: PublicKeyCredential): Json {
  const r = c.response as AuthenticatorAttestationResponse & AuthenticatorAssertionResponse;
  const response: Json = { clientDataJSON: bytesToB64url(r.clientDataJSON) };
  if ("attestationObject" in r && r.attestationObject) {
    response.attestationObject = bytesToB64url(r.attestationObject);
    if (typeof r.getTransports === "function") response.transports = r.getTransports();
  }
  if ("authenticatorData" in r && r.authenticatorData) {
    response.authenticatorData = bytesToB64url(r.authenticatorData);
    response.signature = bytesToB64url(r.signature);
    if (r.userHandle) response.userHandle = bytesToB64url(r.userHandle);
  }
  return {
    id: c.id,
    rawId: bytesToB64url(c.rawId),
    type: c.type,
    response,
    clientExtensionResults: c.getClientExtensionResults?.() ?? {},
    authenticatorAttachment: c.authenticatorAttachment ?? undefined,
  };
}

export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function" && !!navigator.credentials;
}

/**
 * The whole ceremony: options → browser prompt → verify. Throws when the user cancels
 * (`NotAllowedError`) or the server refuses; callers treat that as "no passkey", never a block.
 */
export async function runPasskey(kind: PasskeyKind, s: Pick<Session, "session_id" | "nonce">): Promise<PasskeyVerifyResponse> {
  const o = (await passkeyOptions(kind, s)) as Json;
  const cred =
    kind === "register"
      ? await navigator.credentials.create({ publicKey: creationOptions(o) })
      : await navigator.credentials.get({ publicKey: requestOptions(o) });
  if (!cred) throw new Error("No credential returned");
  return passkeyVerify(kind, s, credentialToJson(cred as PublicKeyCredential));
}

// The passkey this device registered, so the next POST /sessions can name it (contracts §1
// `credential_id`: a known device with a good history gets a shorter plan).
const CREDENTIAL_KEY = "probatio.credential_id";

export function savedCredential(): string | undefined {
  try {
    return localStorage.getItem(CREDENTIAL_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveCredential(id: string) {
  try {
    localStorage.setItem(CREDENTIAL_KEY, id);
  } catch {
    // private mode: the passkey still works, the device just isn't remembered
  }
}
