import os
import re

from flask import Blueprint, request, jsonify, make_response, g, current_app

from config.database import supabase
from services.admin_auth import (
    SESSION_COOKIE_NAME,
    admin_required,
    create_admin_session,
    create_password_hash,
    get_current_admin,
    hash_token,
    verify_password
)

admin_auth_bp = Blueprint("admin_auth", __name__)


def cookie_options():
    is_production = os.getenv("RENDER") == "true"

    return {
        "httponly": True,
        "secure": is_production,
        "samesite": "None" if is_production else "Lax",
        "path": "/",
    }


@admin_auth_bp.route("/api/admin/auth/login", methods=["POST"])
def admin_login():
    payload = request.get_json(silent=True) or {}
    username = str(payload.get("username") or "").strip().lower()
    password = str(payload.get("password") or "")

    if not username or not password:
        return jsonify({
            "success": False,
            "message": "กรุณากรอก Username และ Password"
        }), 400

    try:
        result = (
            supabase.table("admin_users")
            .select("id, username, password_hash, full_name, is_active")
            .eq("username", username)
            .limit(1)
            .execute()
        )

        if not result.data:
            return jsonify({
                "success": False,
                "message": "Username หรือ Password ไม่ถูกต้อง"
            }), 401

        admin = result.data[0]

        if not admin.get("is_active"):
            return jsonify({
                "success": False,
                "message": "บัญชี Admin ถูกระงับ"
            }), 403

        if not verify_password(admin["password_hash"], password):
            return jsonify({
                "success": False,
                "message": "Username หรือ Password ไม่ถูกต้อง"
            }), 401

        token, expires_at = create_admin_session(admin["id"])

        response = make_response(jsonify({
            "success": True,
            "message": "เข้าสู่ระบบสำเร็จ",
            "admin": {
                "id": admin["id"],
                "username": admin["username"],
                "full_name": admin["full_name"]
            }
        }))

        response.set_cookie(
            SESSION_COOKIE_NAME,
            token,
            expires=expires_at,
            **cookie_options()
        )
        return response, 200

    except Exception:
        current_app.logger.exception("Admin login failed")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถเข้าสู่ระบบได้"
        }), 500


@admin_auth_bp.route("/api/admin/auth/me", methods=["GET"])
def admin_me():
    try:
        admin = get_current_admin()
        if not admin:
            return jsonify({
                "success": False,
                "message": "ยังไม่ได้เข้าสู่ระบบ"
            }), 401

        return jsonify({
            "success": True,
            "admin": admin
        }), 200

    except Exception:
        current_app.logger.exception("Admin session check failed")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถตรวจสอบ Session ได้"
        }), 500


@admin_auth_bp.route("/api/admin/auth/logout", methods=["POST"])
def admin_logout():
    token = request.cookies.get(SESSION_COOKIE_NAME)
    deletion_failed = False

    if token:
        try:
            supabase.table("admin_sessions").delete().eq(
                "token_hash", hash_token(token)
            ).execute()
        except Exception:
            deletion_failed = True
            current_app.logger.exception("Admin logout session deletion failed")

    response = make_response(jsonify({
        "success": not deletion_failed,
        "message": "ออกจากระบบสำเร็จ" if not deletion_failed else "ลบ Session ในฐานข้อมูลไม่สำเร็จ"
    }))
    response.delete_cookie(SESSION_COOKIE_NAME, **cookie_options())
    response.headers["Cache-Control"] = "no-store"
    return response, 200 if not deletion_failed else 500

@admin_auth_bp.route("/api/admin/accounts", methods=["GET"])
@admin_required
def get_admin_accounts():
    result = (
        supabase.table("admin_users")
        .select("id, username, full_name, is_active, created_at")
        .order("id")
        .execute()
    )
    return jsonify({
        "success": True,
        "admins": result.data or []
    }), 200


@admin_auth_bp.route("/api/admin/accounts", methods=["POST"])
@admin_required
def create_admin_account():
    payload = request.get_json(silent=True) or {}

    username = str(payload.get("username") or "").strip().lower()
    password = str(payload.get("password") or "")
    full_name = str(payload.get("full_name") or "").strip()

    if not re.fullmatch(r"[a-z0-9._-]{4,40}", username):
        return jsonify({
            "success": False,
            "message": "Username ต้องมี 4-40 ตัว และใช้ a-z, 0-9, . _ -"
        }), 400

    if len(password) < 12:
        return jsonify({
            "success": False,
            "message": "Password ต้องมีอย่างน้อย 12 ตัวอักษร"
        }), 400

    if not full_name:
        return jsonify({
            "success": False,
            "message": "กรุณาระบุชื่อ Admin"
        }), 400

    try:
        existing = (
            supabase.table("admin_users")
            .select("id")
            .eq("username", username)
            .limit(1)
            .execute()
        )
        if existing.data:
            return jsonify({
                "success": False,
                "message": "Username นี้มีอยู่แล้ว"
            }), 409

        result = supabase.table("admin_users").insert({
            "username": username,
            "password_hash": create_password_hash(password),
            "full_name": full_name,
            "is_active": True
        }).execute()

        created = result.data[0]
        return jsonify({
            "success": True,
            "message": "สร้างบัญชี Admin สำเร็จ",
            "admin": {
                "id": created["id"],
                "username": created["username"],
                "full_name": created["full_name"],
                "is_active": created["is_active"]
            }
        }), 201

    except Exception:
        current_app.logger.exception("Create admin account failed")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถสร้างบัญชี Admin ได้"
        }), 500


@admin_auth_bp.route(
    "/api/admin/accounts/<int:admin_id>/status",
    methods=["PATCH"]
)
@admin_required
def update_admin_status(admin_id):
    payload = request.get_json(silent=True) or {}
    is_active = payload.get("is_active")

    if not isinstance(is_active, bool):
        return jsonify({
            "success": False,
            "message": "is_active ต้องเป็น true หรือ false"
        }), 400

    if admin_id == g.current_admin["id"] and not is_active:
        return jsonify({
            "success": False,
            "message": "ไม่สามารถระงับบัญชีของตัวเองได้"
        }), 400

    try:
        existing = (
            supabase.table("admin_users")
            .select("id")
            .eq("id", admin_id)
            .limit(1)
            .execute()
        )
        if not existing.data:
            return jsonify({
                "success": False,
                "message": "ไม่พบบัญชี Admin"
            }), 404

        supabase.table("admin_users").update({
            "is_active": is_active
        }).eq("id", admin_id).execute()

        if not is_active:
            supabase.table("admin_sessions").delete().eq(
                "admin_id", admin_id
            ).execute()

        return jsonify({
            "success": True,
            "message": "อัปเดตสถานะ Admin สำเร็จ"
        }), 200

    except Exception:
        current_app.logger.exception("Update admin status failed")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถอัปเดตสถานะ Admin ได้"
        }), 500
