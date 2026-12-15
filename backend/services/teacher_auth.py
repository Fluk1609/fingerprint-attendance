import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps

from flask import request, jsonify, g, current_app
from werkzeug.security import check_password_hash

from config.database import supabase


SESSION_COOKIE_NAME = "teacher_session"
SESSION_EXPIRE_HOURS = 12


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return check_password_hash(password_hash, password)
    except (TypeError, ValueError):
        return False


def create_teacher_session(teacher_id: int):
    token = secrets.token_urlsafe(48)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=SESSION_EXPIRE_HOURS)

    supabase.table("teacher_sessions").insert({
        "teacher_id": teacher_id,
        "token_hash": hash_token(token),
        "expires_at": expires_at.isoformat()
    }).execute()

    return token, expires_at


def get_current_teacher():
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        return None

    result = (
        supabase.table("teacher_sessions")
        .select("id, teacher_id, expires_at")
        .eq("token_hash", hash_token(token))
        .limit(1)
        .execute()
    )

    if not result.data:
        return None

    session = result.data[0]
    expires_at = datetime.fromisoformat(session["expires_at"].replace("Z", "+00:00"))

    if expires_at <= datetime.now(timezone.utc):
        supabase.table("teacher_sessions").delete().eq("id", session["id"]).execute()
        return None

    teacher_result = (
        supabase.table("teacher_users")
        .select("id, username, full_name, is_active")
        .eq("id", session["teacher_id"])
        .limit(1)
        .execute()
    )

    if not teacher_result.data:
        return None

    teacher = teacher_result.data[0]
    if not teacher.get("is_active"):
        return None

    return {
        "id": teacher["id"],
        "username": teacher["username"],
        "full_name": teacher["full_name"],
        "role": "teacher"
    }


def teacher_required(func):
    @wraps(func)
    def wrapper(*args, **kwargs):
        try:
            teacher = get_current_teacher()
            if not teacher:
                return jsonify({
                    "success": False,
                    "message": "กรุณาเข้าสู่ระบบอาจารย์"
                }), 401

            g.current_teacher = teacher
            return func(*args, **kwargs)
        except Exception:
            current_app.logger.exception("Teacher authentication error")
            return jsonify({
                "success": False,
                "message": "ไม่สามารถตรวจสอบสิทธิ์อาจารย์ได้"
            }), 500

    return wrapper
