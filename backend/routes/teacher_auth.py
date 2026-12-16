import os
import re

from flask import Blueprint, request, jsonify, make_response, current_app

from config.database import supabase
from services.teacher_auth import (
    SESSION_COOKIE_NAME,
    create_teacher_session,
    get_current_teacher,
    hash_token,
    verify_password,
)
from services.admin_auth import admin_required, create_password_hash

teacher_auth_bp = Blueprint("teacher_auth", __name__)


def cookie_options():
    is_production = os.getenv("RENDER") == "true"
    return {
        "httponly": True,
        "secure": is_production,
        "samesite": "None" if is_production else "Lax",
        "path": "/",
    }


@teacher_auth_bp.route("/api/teacher/auth/login", methods=["POST"])
def teacher_login():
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
            supabase.table("teacher_users")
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

        teacher = result.data[0]

        if not teacher.get("is_active"):
            return jsonify({
                "success": False,
                "message": "บัญชีอาจารย์ถูกระงับ"
            }), 403

        if not verify_password(teacher.get("password_hash"), password):
            return jsonify({
                "success": False,
                "message": "Username หรือ Password ไม่ถูกต้อง"
            }), 401

        token, expires_at = create_teacher_session(teacher["id"])
        response = make_response(jsonify({
            "success": True,
            "message": "เข้าสู่ระบบสำเร็จ",
            "teacher": {
                "id": teacher["id"],
                "username": teacher["username"],
                "full_name": teacher["full_name"],
                "role": "teacher"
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
        current_app.logger.exception("Teacher login failed")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถเข้าสู่ระบบได้"
        }), 500


@teacher_auth_bp.route("/api/teacher/auth/me", methods=["GET"])
def teacher_me():
    try:
        teacher = get_current_teacher()
        if not teacher:
            return jsonify({
                "success": False,
                "message": "ยังไม่ได้เข้าสู่ระบบอาจารย์"
            }), 401

        return jsonify({
            "success": True,
            "teacher": teacher
        }), 200
    except Exception:
        current_app.logger.exception("Teacher session check failed")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถตรวจสอบ Session ได้"
        }), 500


@teacher_auth_bp.route("/api/teacher/auth/logout", methods=["POST"])
def teacher_logout():
    token = request.cookies.get(SESSION_COOKIE_NAME)
    deletion_failed = False

    if token:
        try:
            supabase.table("teacher_sessions").delete().eq(
                "token_hash", hash_token(token)
            ).execute()
        except Exception:
            deletion_failed = True
            current_app.logger.exception("Teacher logout session deletion failed")

    response = make_response(jsonify({
        "success": not deletion_failed,
        "message": "ออกจากระบบสำเร็จ" if not deletion_failed else "ลบ Session ในฐานข้อมูลไม่สำเร็จ"
    }))
    response.delete_cookie(SESSION_COOKIE_NAME, **cookie_options())
    response.headers["Cache-Control"] = "no-store"
    return response, 200 if not deletion_failed else 500

# Teacher account administration (Admin session required)
def _teacher_payload(payload, require_password=False):
    full_name = str(payload.get("full_name") or "").strip()
    username = str(payload.get("username") or "").strip().lower()
    password = str(payload.get("password") or "")

    if not full_name:
        return None, (jsonify({"success": False, "message": "กรุณาระบุชื่อ-นามสกุล"}), 400)
    if not re.fullmatch(r"[a-z0-9._-]{4,40}", username):
        return None, (jsonify({"success": False, "message": "Username ต้องมี 4-40 ตัว และใช้ a-z, 0-9, . _ -"}), 400)
    if (require_password or password) and len(password) < 8:
        return None, (jsonify({"success": False, "message": "Password ต้องมีอย่างน้อย 8 ตัวอักษร"}), 400)
    return {"full_name": full_name, "username": username, "password": password}, None


@teacher_auth_bp.route("/api/admin/teachers", methods=["GET"])
@admin_required
def admin_list_teachers():
    try:
        result = (supabase.table("teacher_users")
                  .select("id, username, full_name, is_active, created_at")
                  .order("id").execute())
        return jsonify({"success": True, "teachers": result.data or []}), 200
    except Exception:
        current_app.logger.exception("List teachers failed")
        return jsonify({"success": False, "message": "ไม่สามารถโหลดรายชื่ออาจารย์ได้"}), 500


@teacher_auth_bp.route("/api/admin/teachers", methods=["POST"])
@admin_required
def admin_create_teacher():
    payload, error = _teacher_payload(request.get_json(silent=True) or {}, True)
    if error:
        return error
    try:
        existing = (supabase.table("teacher_users").select("id")
                    .eq("username", payload["username"]).limit(1).execute())
        if existing.data:
            return jsonify({"success": False, "message": "Username นี้มีอยู่แล้ว"}), 409
        result = supabase.table("teacher_users").insert({
            "username": payload["username"],
            "full_name": payload["full_name"],
            "password_hash": create_password_hash(payload["password"]),
            "is_active": True
        }).execute()
        teacher = result.data[0]
        return jsonify({"success": True, "message": "เพิ่มอาจารย์เรียบร้อยแล้ว", "teacher": {
            "id": teacher["id"], "username": teacher["username"],
            "full_name": teacher["full_name"], "is_active": teacher["is_active"]
        }}), 201
    except Exception:
        current_app.logger.exception("Create teacher failed")
        return jsonify({"success": False, "message": "ไม่สามารถเพิ่มอาจารย์ได้"}), 500


@teacher_auth_bp.route("/api/admin/teachers/<int:teacher_id>", methods=["PATCH"])
@admin_required
def admin_update_teacher(teacher_id):
    payload = request.get_json(silent=True) or {}
    updates = {}
    if "full_name" in payload or "username" in payload:
        normalized, error = _teacher_payload({
            "full_name": payload.get("full_name"),
            "username": payload.get("username"),
            "password": payload.get("password", "")
        }, False)
        if error:
            return error
        updates.update(full_name=normalized["full_name"], username=normalized["username"])
        if normalized["password"]:
            updates["password_hash"] = create_password_hash(normalized["password"])
    elif payload.get("password"):
        if len(str(payload["password"])) < 8:
            return jsonify({"success": False, "message": "Password ต้องมีอย่างน้อย 8 ตัวอักษร"}), 400
        updates["password_hash"] = create_password_hash(str(payload["password"]))

    if "is_active" in payload:
        if not isinstance(payload["is_active"], bool):
            return jsonify({"success": False, "message": "is_active ต้องเป็น true หรือ false"}), 400
        updates["is_active"] = payload["is_active"]

    if not updates:
        return jsonify({"success": False, "message": "ไม่มีข้อมูลที่ต้องการแก้ไข"}), 400

    try:
        existing = (supabase.table("teacher_users").select("id")
                    .eq("id", teacher_id).limit(1).execute())
        if not existing.data:
            return jsonify({"success": False, "message": "ไม่พบข้อมูลอาจารย์"}), 404
        if "username" in updates:
            duplicate = (supabase.table("teacher_users").select("id")
                         .eq("username", updates["username"]).neq("id", teacher_id).limit(1).execute())
            if duplicate.data:
                return jsonify({"success": False, "message": "Username นี้มีอยู่แล้ว"}), 409
        result = (supabase.table("teacher_users").update(updates)
                  .eq("id", teacher_id).execute())
        if updates.get("is_active") is False:
            supabase.table("teacher_sessions").delete().eq("teacher_id", teacher_id).execute()
        teacher = result.data[0] if result.data else {"id": teacher_id}
        return jsonify({"success": True, "message": "บันทึกข้อมูลอาจารย์เรียบร้อยแล้ว", "teacher": teacher}), 200
    except Exception:
        current_app.logger.exception("Update teacher failed")
        return jsonify({"success": False, "message": "ไม่สามารถแก้ไขข้อมูลอาจารย์ได้"}), 500


# Keep the registration endpoint used by the login popup, but require Admin authentication.
@teacher_auth_bp.route("/api/teacher/auth/register", methods=["POST"])
@admin_required
def register_teacher_from_login():
    return admin_create_teacher()
