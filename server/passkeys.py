"""Passkeys (WebAuthn via py_webauthn). Every ceremony is bound to a Probatio session (session_id + nonce),
so the server knows which session the passkey confirms. Only a sign-in (auth) with a passkey registered
before this session started counts for high-risk actions; registering a new one only enrols the device.
Known limit: someone can register in a throwaway session first, then sign in; the passkey still makes
them accountable. Ceremonies also work after /finish: call /finish again to get the updated decision.
Options responses are the standard WebAuthn JSON for navigator.credentials.create()/get()."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from webauthn import (
    generate_authentication_options, generate_registration_options,
    verify_authentication_response, verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url, options_to_json_dict
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria, PublicKeyCredentialDescriptor, ResidentKeyRequirement,
    UserVerificationRequirement,
)

from config import Settings
from sessions import get_cfg, get_store, load_session
from store import DeviceRecord, Store

router = APIRouter(prefix="/passkeys", tags=["passkeys"])


class CeremonyStart(BaseModel):
    session_id: str
    nonce: str


class CeremonyFinish(CeremonyStart):
    credential: dict[str, Any]


class PasskeyVerified(BaseModel):
    ok: bool = True
    credential_id: str


def _origins(cfg: Settings) -> list[str]:
    return [o.strip() for o in cfg.webauthn_origin.split(",") if o.strip()]


@router.post("/register/options")
def register_options(body: CeremonyStart, store: Store = Depends(get_store), cfg: Settings = Depends(get_cfg)) -> dict[str, Any]:
    rec = load_session(store, cfg, body.session_id, body.nonce, open_only=False)
    opts = generate_registration_options(
        rp_id=cfg.webauthn_rp_id,
        rp_name=cfg.webauthn_rp_name,
        user_name=rec.nickname,
        user_id=uuid.UUID(rec.id).bytes,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
    )
    store.set_challenge(rec.id, opts.challenge, "register")
    return options_to_json_dict(opts)


@router.post("/register/verify", response_model=PasskeyVerified)
def register_verify(body: CeremonyFinish, store: Store = Depends(get_store), cfg: Settings = Depends(get_cfg)) -> PasskeyVerified:
    rec = load_session(store, cfg, body.session_id, body.nonce, open_only=False)
    if rec.passkey_challenge is None or rec.passkey_challenge_kind != "register":
        raise HTTPException(400, "no registration in progress")
    try:
        v = verify_registration_response(
            credential=body.credential, expected_challenge=rec.passkey_challenge,
            expected_rp_id=cfg.webauthn_rp_id, expected_origin=_origins(cfg),
            require_user_verification=True,  # PIN or biometric, not just a touch
        )
    except Exception as e:  # py_webauthn raises several exception types for bad input
        raise HTTPException(400, f"registration failed: {e}")
    cred_id = bytes_to_base64url(v.credential_id)
    if store.get_device(cred_id) is not None:
        raise HTTPException(409, "credential already registered")
    store.add_device(DeviceRecord(credential_id=cred_id, public_key=v.credential_public_key,
                                  sign_count=v.sign_count, user_handle=rec.id))
    store.mark_passkey(rec.id, cred_id, signed_in=False)  # a brand-new passkey binds nobody yet
    return PasskeyVerified(credential_id=cred_id)


@router.post("/auth/options")
def auth_options(body: CeremonyStart, store: Store = Depends(get_store), cfg: Settings = Depends(get_cfg)) -> dict[str, Any]:
    rec = load_session(store, cfg, body.session_id, body.nonce, open_only=False)
    allow = None
    if rec.claimed_credential_id and store.get_device(rec.claimed_credential_id):
        allow = [PublicKeyCredentialDescriptor(id=base64url_to_bytes(rec.claimed_credential_id))]
    opts = generate_authentication_options(
        rp_id=cfg.webauthn_rp_id, allow_credentials=allow,
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    store.set_challenge(rec.id, opts.challenge, "auth")
    return options_to_json_dict(opts)


@router.post("/auth/verify", response_model=PasskeyVerified)
def auth_verify(body: CeremonyFinish, store: Store = Depends(get_store), cfg: Settings = Depends(get_cfg)) -> PasskeyVerified:
    rec = load_session(store, cfg, body.session_id, body.nonce, open_only=False)
    if rec.passkey_challenge is None or rec.passkey_challenge_kind != "auth":
        raise HTTPException(400, "no sign-in in progress")
    cred_id = body.credential.get("id")
    dev = store.get_device(cred_id) if isinstance(cred_id, str) else None
    if dev is None:
        raise HTTPException(400, "unknown credential")
    try:
        v = verify_authentication_response(
            credential=body.credential, expected_challenge=rec.passkey_challenge,
            expected_rp_id=cfg.webauthn_rp_id, expected_origin=_origins(cfg),
            credential_public_key=dev.public_key, credential_current_sign_count=dev.sign_count,
            require_user_verification=True,
        )
    except Exception as e:
        raise HTTPException(400, f"sign-in failed: {e}")
    store.update_sign_count(dev.credential_id, v.new_sign_count)
    # Only a passkey that existed before this session confirms anything (same-session register+sign-in doesn't).
    store.mark_passkey(rec.id, dev.credential_id, signed_in=dev.created_at < rec.created_at)
    return PasskeyVerified(credential_id=dev.credential_id)

