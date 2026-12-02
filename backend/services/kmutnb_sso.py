import os
import secrets
import hashlib
import base64
import time

import requests
from flask import session, current_app
from authlib.jose import jwt, JsonWebKey


def _required_env(name):
    value = os.getenv(name)
    if not value:
        raise RuntimeError(f"Missing environment variable: {name}")
    return value


def _base64url(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("utf-8")


def get_sso_config():
    return {
        "client_id": _required_env("KMUTNB_CLIENT_ID"),
        "client_secret": _required_env("KMUTNB_CLIENT_SECRET"),
        "issuer": _required_env("KMUTNB_ISSUER"),
        "authorize_url": _required_env("KMUTNB_AUTHORIZE_URL"),
        "token_url": _required_env("KMUTNB_TOKEN_URL"),
        "userinfo_url": _required_env("KMUTNB_USERINFO_URL"),
        "jwks_url": _required_env("KMUTNB_JWKS_URL"),
        "redirect_uri": _required_env("KMUTNB_REDIRECT_URI"),
    }


def build_authorization_url():
    config = get_sso_config()

    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    verifier = _base64url(secrets.token_bytes(48))
    challenge = _base64url(
        hashlib.sha256(verifier.encode("ascii")).digest()
    )

    session["kmutnb_state"] = state
    session["kmutnb_nonce"] = nonce
    session["kmutnb_verifier"] = verifier

    params = {
        "response_type": "code",
        "client_id": config["client_id"],
        "redirect_uri": config["redirect_uri"],
        "scope": "openid profile student_info",
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }

    from urllib.parse import urlencode

    return config["authorize_url"] + "?" + urlencode(params)


def exchange_code(code, returned_state):
    config = get_sso_config()

    expected_state = session.pop("kmutnb_state", None)
    expected_nonce = session.pop("kmutnb_nonce", None)
    verifier = session.pop("kmutnb_verifier", None)

    if not expected_state or not secrets.compare_digest(
        expected_state, returned_state or ""
    ):
        raise ValueError("Invalid SSO state")

    if not expected_nonce or not verifier:
        raise ValueError("SSO session expired. Please login again.")

    response = requests.post(
        config["token_url"],
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": config["redirect_uri"],
            "client_id": config["client_id"],
            "client_secret": config["client_secret"],
            "code_verifier": verifier,
        },
        headers={"Accept": "application/json"},
        timeout=15,
    )
    response.raise_for_status()
    token_data = response.json()

    id_token = token_data.get("id_token")
    access_token = token_data.get("access_token")

    if not id_token or not access_token:
        raise ValueError("SSO did not return required tokens")

    validate_id_token(id_token, expected_nonce, config)

    userinfo_response = requests.get(
        config["userinfo_url"],
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=15,
    )
    userinfo_response.raise_for_status()

    return userinfo_response.json()


def validate_id_token(id_token, expected_nonce, config):
    jwks_response = requests.get(config["jwks_url"], timeout=15)
    jwks_response.raise_for_status()

    key_set = JsonWebKey.import_key_set(jwks_response.json())

    claims = jwt.decode(
        id_token,
        key_set,
        claims_options={
            "iss": {"essential": True, "value": config["issuer"]},
            "aud": {"essential": True, "value": config["client_id"]},
            "exp": {"essential": True},
            "iat": {"essential": True},
            "nonce": {"essential": True, "value": expected_nonce},
        },
    )

    claims.validate(leeway=60)

    if claims.get("iss") != config["issuer"]:
        raise ValueError("Invalid token issuer")

    audience = claims.get("aud")
    if config["client_id"] not in (
        audience if isinstance(audience, list) else [audience]
    ):
        raise ValueError("Invalid token audience")

    if int(claims.get("exp", 0)) <= int(time.time()):
        raise ValueError("ID Token has expired")

    return dict(claims)


def extract_student_code(userinfo):
    student_info = userinfo.get("kmutnb_student_info")

    if isinstance(student_info, str):
        import json
        try:
            student_info = json.loads(student_info)
        except ValueError:
            student_info = None

    if not isinstance(student_info, dict):
        raise ValueError(
            "ไม่พบข้อมูลนักศึกษาจาก KMUTNB SSO"
        )

    student_code = str(
        student_info.get("stu_code") or ""
    ).strip()

    if not student_code:
        raise ValueError(
            "บัญชี SSO นี้ไม่มีรหัสนักศึกษา"
        )

    return student_code
