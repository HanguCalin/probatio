"""A tiny software passkey (ES256, 'none' attestation) for tests. Stands in for a phone or Chrome's virtual authenticator."""

import hashlib
import json
import os
import struct

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from webauthn.helpers import bytes_to_base64url, encode_cbor


class SoftAuthenticator:
    def __init__(self, rp_id: str = "localhost", origin: str = "http://localhost:3000", uv: bool = True) -> None:
        self.rp_id, self.origin, self.uv = rp_id, origin, uv
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.cred_id = os.urandom(16)
        self.sign_count = 0

    @property
    def credential_id(self) -> str:
        return bytes_to_base64url(self.cred_id)

    def _cose_key(self) -> bytes:
        nums = self.key.public_key().public_numbers()
        return encode_cbor({1: 2, 3: -7, -1: 1, -2: nums.x.to_bytes(32, "big"), -3: nums.y.to_bytes(32, "big")})

    def _client_data(self, kind: str, challenge: str, origin: str | None) -> bytes:
        return json.dumps({"type": kind, "challenge": challenge, "origin": origin or self.origin,
                           "crossOrigin": False}).encode()

    def create(self, options: dict, origin: str | None = None) -> dict:
        rp_hash = hashlib.sha256(self.rp_id.encode()).digest()
        attested = bytes(16) + struct.pack(">H", len(self.cred_id)) + self.cred_id + self._cose_key()
        auth_data = rp_hash + bytes([0x45 if self.uv else 0x41]) + struct.pack(">I", self.sign_count) + attested  # UP|UV|AT
        att_obj = encode_cbor({"fmt": "none", "attStmt": {}, "authData": auth_data})
        cd = self._client_data("webauthn.create", options["challenge"], origin)
        return {"id": self.credential_id, "rawId": self.credential_id, "type": "public-key",
                "response": {"clientDataJSON": bytes_to_base64url(cd),
                             "attestationObject": bytes_to_base64url(att_obj)}}

    def get(self, options: dict, origin: str | None = None) -> dict:
        self.sign_count += 1
        rp_hash = hashlib.sha256(self.rp_id.encode()).digest()
        auth_data = rp_hash + bytes([0x05 if self.uv else 0x01]) + struct.pack(">I", self.sign_count)       # UP|UV
        cd = self._client_data("webauthn.get", options["challenge"], origin)
        sig = self.key.sign(auth_data + hashlib.sha256(cd).digest(), ec.ECDSA(hashes.SHA256()))
        return {"id": self.credential_id, "rawId": self.credential_id, "type": "public-key",
                "response": {"clientDataJSON": bytes_to_base64url(cd),
                             "authenticatorData": bytes_to_base64url(auth_data),
                             "signature": bytes_to_base64url(sig)}}
