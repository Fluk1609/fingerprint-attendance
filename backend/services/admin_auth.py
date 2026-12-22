import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps

from flask import request, jsonify, g, current_app
from werkzeug.security import generate_password_hash, check_password_hash

from config.database import supabase


SESSION_COOKIE_NAME = "admin_session"
SESSION_EXPIRE_HOURS = 12


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_password_hash(password: str) -> str:
    return generate_password_hash(password, method="scrypt")


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return check_password_hash(password_hash, password)
    except (TypeError, ValueError):
        return False


def create_admin_session(admin_id: int):
    token = secrets.token_urlsafe(48)
    expires_at = datetime.now(timezone.utc) + timedelta(
        hours=SESSION_EXPIRE_HOURS
    )

    supabase.table("admin_sessions").insert({
        "admin_id": admin_id,
        "token_hash": hash_token(token),
        "expires_at": expires_at.isoformat()
    }).execute()

    return token, expires_at


def get_current_admin():
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        return None

    result = (
        supabase.table("admin_sessions")
        .select("id, admin_id, expires_at")
        .eq("token_hash", hash_token(token))
        .limit(1)
        .execute()
    )

    if not result.data:
        return None

    session = result.data[0]

    # Supabase normally returns an ISO string, but some adapters may return
    # a datetime object. Handle both formats and normalize timezone safely.
    expires_value = session.get("expires_at")
    if isinstance(expires_value, datetime):
        expires_at = expires_value
    elif isinstance(expires_value, str) and expires_value.strip():
        expires_at = datetime.fromisoformat(
            expires_value.strip().replace("Z", "+00:00")
        )
    else:
        current_app.logger.error(
            "Admin session has invalid expires_at value: %r",
            expires_value
        )
        return None

    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    else:
        expires_at = expires_at.astimezone(timezone.utc)

    if expires_at <= datetime.now(timezone.utc):
        supabase.table("admin_sessions").delete().eq(
            "id", session["id"]
        ).execute()
        return None

    admin_result = (
        supabase.table("admin_users")
        .select("id, username, full_name, is_active")
        .eq("id", session["admin_id"])
        .limit(1)
        .execute()
    )

    if not admin_result.data:
        return None

    admin = admin_result.data[0]
    if not admin.get("is_active"):
        return None

    return {
        "id": admin["id"],
        "username": admin["username"],
        "full_name": admin["full_name"]
    }


def admin_required(func):
    @wraps(func)
    def wrapper(*args, **kwargs):
        try:
            admin = get_current_admin()
            if not admin:
                return jsonify({
                    "success": False,
                    "message": "กรุณาเข้าสู่ระบบ Admin"
                }), 401

            g.current_admin = admin
            return func(*args, **kwargs)

        except Exception:
            # Keep the detailed exception in the backend log for diagnosis.
            current_app.logger.exception(
                "Admin authentication error while validating admin_session"
            )
            return jsonify({
                "success": False,
                "message": "ไม่สามารถตรวจสอบสิทธิ์ Admin ได้"
            }), 500

    return wrapper
