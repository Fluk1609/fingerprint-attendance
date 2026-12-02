import os
from flask import (
    Blueprint, jsonify, redirect, request,
    make_response, current_app, session
)
from config.database import supabase
from services.kmutnb_sso import (
    build_authorization_url,
    exchange_code,
    extract_student_code,
)
from services.student_auth import (
    create_student_session,
    get_current_student,
    revoke_student_session,
    SESSION_COOKIE_NAME,
    SESSION_HOURS,
)

student_portal_bp = Blueprint(
    "student_portal",
    __name__,
    url_prefix="/api/student-portal"
)


def _set_session_cookie(response, token):
    is_production = os.getenv("FLASK_ENV") == "production"

    response.set_cookie(
        SESSION_COOKIE_NAME,
        token,
        max_age=SESSION_HOURS * 60 * 60,
        httponly=True,
        secure=is_production,
        samesite="None" if is_production else "Lax",
        path="/",
    )
    return response


def _clear_session_cookie(response):
    is_production = os.getenv("FLASK_ENV") == "production"

    response.delete_cookie(
        SESSION_COOKIE_NAME,
        path="/",
        secure=is_production,
        httponly=True,
        samesite="None" if is_production else "Lax",
    )
    return response


@student_portal_bp.route("/login", methods=["GET"])
def student_login():
    try:
        return redirect(build_authorization_url())
    except Exception:
        current_app.logger.exception("Unable to start KMUTNB SSO")
        return jsonify({
            "success": False,
            "message": "KMUTNB SSO ยังไม่ได้ตั้งค่าหรือยังไม่ได้ลงทะเบียน"
        }), 503


@student_portal_bp.route("/callback", methods=["GET"])
def student_callback():
    error = request.args.get("error")
    if error:
        return jsonify({
            "success": False,
            "message": "KMUTNB SSO ไม่อนุญาตให้เข้าสู่ระบบ"
        }), 401

    code = request.args.get("code")
    state = request.args.get("state")

    if not code or not state:
        return jsonify({
            "success": False,
            "message": "ข้อมูล Callback ไม่ครบถ้วน"
        }), 400

    try:
        userinfo = exchange_code(code, state)
        student_code = extract_student_code(userinfo)

        user_response = (
            supabase.table("users")
            .select(
                "id, student_id, full_name, department, email, section_id"
            )
            .eq("student_id", student_code)
            .limit(1)
            .execute()
        )

        users = user_response.data or []

        if not users:
            return jsonify({
                "success": False,
                "message": "ไม่พบรหัสนักศึกษาในระบบ Fingerprint Attendance"
            }), 403

        user = users[0]
        token = create_student_session(user["id"])

        # ป้องกัน session fixation
        session.clear()

        frontend_url = current_app.config.get(
            "STUDENT_FRONTEND_URL",
            "http://localhost:5173"
        )

        response = make_response(
            redirect(f"{frontend_url}/")
        )
        return _set_session_cookie(response, token)

    except ValueError as exc:
        return jsonify({
            "success": False,
            "message": str(exc)
        }), 401

    except Exception:
        current_app.logger.exception("Student SSO callback failed")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถเข้าสู่ระบบ Student Portal ได้"
        }), 500


@student_portal_bp.route("/me", methods=["GET"])
def student_me():
    student = get_current_student()

    if not student:
        return jsonify({
            "success": False,
            "authenticated": False,
            "message": "กรุณาเข้าสู่ระบบ"
        }), 401

    return jsonify({
        "success": True,
        "authenticated": True,
        "student": student
    }), 200


@student_portal_bp.route("/logout", methods=["POST"])
def student_logout():
    try:
        revoke_student_session()
        response = make_response(jsonify({
            "success": True,
            "message": "ออกจากระบบสำเร็จ"
        }))
        return _clear_session_cookie(response), 200

    except Exception:
        current_app.logger.exception("Student logout failed")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถออกจากระบบได้"
        }), 500


@student_portal_bp.route("/attendance", methods=["GET"])
def student_attendance():
    student = get_current_student()

    if not student:
        return jsonify({
            "success": False,
            "message": "กรุณาเข้าสู่ระบบ"
        }), 401

    try:
        page = max(request.args.get("page", 1, type=int), 1)
        per_page = min(
            max(request.args.get("limit", 20, type=int), 1),
            100
        )

        start = (page - 1) * per_page
        end = start + per_page - 1

        response = (
            supabase.table("scan_logs")
            .select("""
                id,
                scanned_at,
                status,
                subject_id,
                subjects (
                    id,
                    code,
                    name
                )
            """, count="exact")
            .eq("user_id", student["id"])
            .order("scanned_at", desc=True)
            .range(start, end)
            .execute()
        )

        return jsonify({
            "success": True,
            "data": response.data or [],
            "pagination": {
                "page": page,
                "limit": per_page,
                "total": response.count or 0,
                "total_pages": (
                    (response.count + per_page - 1) // per_page
                    if response.count else 0
                )
            }
        }), 200

    except Exception:
        current_app.logger.exception(
            "Unable to retrieve student attendance"
        )
        return jsonify({
            "success": False,
            "message": "ไม่สามารถโหลดประวัติการเข้าเรียนได้"
        }), 500


@student_portal_bp.route("/attendance/summary", methods=["GET"])
def student_attendance_summary():
    student = get_current_student()

    if not student:
        return jsonify({
            "success": False,
            "message": "กรุณาเข้าสู่ระบบ"
        }), 401

    try:
        response = (
            supabase.table("scan_logs")
            .select("status")
            .eq("user_id", student["id"])
            .execute()
        )

        logs = response.data or []

        summary = {
            "total": len(logs),
            "on_time": sum(
                1 for row in logs if row.get("status") == "on_time"
            ),
            "late": sum(
                1 for row in logs if row.get("status") == "late"
            ),
            "no_class": sum(
                1 for row in logs if row.get("status") == "no_class"
            ),
        }

        return jsonify({
            "success": True,
            "summary": summary
        }), 200

    except Exception:
        current_app.logger.exception(
            "Unable to calculate student attendance summary"
        )
        return jsonify({
            "success": False,
            "message": "ไม่สามารถโหลดสรุปการเข้าเรียนได้"
        }), 500
