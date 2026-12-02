import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from flask import current_app, request
from config.database import supabase


SESSION_COOKIE_NAME = "student_portal_session"
SESSION_HOURS = 12


def _hash_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_student_session(user_id):
    token = secrets.token_urlsafe(48)
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=SESSION_HOURS)

    supabase.table("student_portal_sessions").insert({
        "user_id": user_id,
        "token_hash": _hash_token(token),
        "expires_at": expires_at.isoformat(),
        "created_at": now.isoformat()
    }).execute()

    return token


def get_current_student():
    token = request.cookies.get(SESSION_COOKIE_NAME)

    if not token:
        return None

    try:
        response = (
            supabase.table("student_portal_sessions")
            .select("id, user_id, expires_at")
            .eq("token_hash", _hash_token(token))
            .limit(1)
            .execute()
        )

        sessions = response.data or []

        if not sessions:
            return None

        session = sessions[0]
        expires_at = datetime.fromisoformat(
            session["expires_at"].replace("Z", "+00:00")
        )

        if expires_at <= datetime.now(timezone.utc):
            supabase.table("student_portal_sessions") \
                .delete().eq("id", session["id"]).execute()
            return None

        user_response = (
            supabase.table("users")
            .select(
                "id, student_id, full_name, department, email, section_id"
            )
            .eq("id", session["user_id"])
            .limit(1)
            .execute()
        )

        users = user_response.data or []
        return users[0] if users else None

    except Exception:
        current_app.logger.exception("Student session validation failed")
        return None


def revoke_student_session():
    token = request.cookies.get(SESSION_COOKIE_NAME)

    if not token:
        return

    supabase.table("student_portal_sessions") \
        .delete().eq("token_hash", _hash_token(token)).execute()
