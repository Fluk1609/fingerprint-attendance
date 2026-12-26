import os
import hmac
import time
import httpx
from flask import Blueprint, jsonify, request, current_app
from datetime import datetime, date, timedelta
from zoneinfo import ZoneInfo

from config.database import supabase

checkin_bp = Blueprint("checkin", __name__)

THAI_TZ = ZoneInfo("Asia/Bangkok")


def execute_with_retry(query, retries=3, base_delay=0.5):
    """
    Execute a read-only Supabase query with a small retry window for
    transient HTTP transport failures (for example, Server disconnected).
    Do not use this helper for INSERT/UPDATE/DELETE operations.
    """
    for attempt in range(retries):
        try:
            return query.execute()
        except httpx.TransportError:
            if attempt >= retries - 1:
                raise
            delay = base_delay * (2 ** attempt)
            current_app.logger.warning(
                "Supabase connection failed; retrying read query (%s/%s) in %.1fs",
                attempt + 1,
                retries - 1,
                delay,
                exc_info=True,
            )
            time.sleep(delay)


def require_scanner_agent():
    expected = os.getenv("SCANNER_AGENT_TOKEN", "")
    supplied = request.headers.get("X-Scanner-Agent-Token", "")
    return bool(expected and supplied and hmac.compare_digest(expected, supplied))


# =========================================================
# Helper: Get Active Semester
# =========================================================

def get_active_semester():
    response = (
        execute_with_retry(supabase.table("semesters")
        .select("id, semester_name, start_date, end_date")
        .eq("is_active", True)
        .limit(1))
    )
    if not response.data:
        return None
    semester = response.data[0]
    semester["start_date"] = date.fromisoformat(str(semester["start_date"]))
    semester["end_date"] = date.fromisoformat(str(semester["end_date"]))
    return semester


def get_semester_date_range():
    semester = get_active_semester()
    if not semester:
        return None
    return semester["start_date"], semester["end_date"]


# =========================================================
# Helper: Get Current Subject
# =========================================================

def get_current_subject():
    now = datetime.now(THAI_TZ)
    semester = get_active_semester()
    if not semester:
        return None
    if not (semester["start_date"] <= now.date() <= semester["end_date"]):
        return None

    response = (
        execute_with_retry(supabase.table("subjects")
        .select(
            "id, code, name, section_name, class_days, "
            "start_time, end_time, late_after_minutes"
        ))
    )
    weekday = now.strftime("%A")
    current_time = now.time().replace(tzinfo=None)
    matches = []

    for subject in response.data or []:
        class_days = subject.get("class_days") or []
        if isinstance(class_days, str):
            class_days = [day.strip() for day in class_days.replace(";", ",").split(",") if day.strip()]
        class_days = [str(day).strip().capitalize() for day in class_days]
        if weekday not in class_days:
            continue
        try:
            start_text = str(subject.get("start_time") or "").strip()
            end_text = str(subject.get("end_time") or "").strip()
            start_time = datetime.strptime(start_text[:8], "%H:%M:%S" if len(start_text) >= 8 else "%H:%M").time()
            end_time = datetime.strptime(end_text[:8], "%H:%M:%S" if len(end_text) >= 8 else "%H:%M").time()
        except ValueError:
            continue
        if start_time <= current_time <= end_time:
            matches.append(subject)

    if not matches:
        return None
    matches.sort(key=lambda subject: str(subject.get("start_time") or ""), reverse=True)
    return matches[0]


def normalize_class_days(value):
    if isinstance(value, str):
        value = value.replace(";", ",").split(",")
    return {str(day).strip().capitalize() for day in (value or []) if str(day).strip()}


def parse_subject_end_time(value):
    text = str(value or "").strip()
    for fmt in ("%H:%M:%S", "%H:%M"):
        try:
            return datetime.strptime(text[:8], fmt).time()
        except ValueError:
            continue
    return None


def parse_subject_start_time(value):
    text = str(value or "").strip()
    for fmt in ("%H:%M:%S", "%H:%M"):
        try:
            return datetime.strptime(text[:8], fmt).time()
        except ValueError:
            continue
    return None


# =========================================================
# GET: Current Subject
# =========================================================

@checkin_bp.route("/api/current-subject", methods=["GET"])
def api_current_subject():
    try:
        subject = get_current_subject()
        if not subject:
            return jsonify({"active": False}), 200
        return jsonify({
            "active": True,
            "id": subject.get("id"),
            "code": subject.get("code"),
            "name": subject.get("name"),
            "section_name": subject.get("section_name"),
            "class_days": subject.get("class_days") or [],
            "start_time": str(subject.get("start_time") or "")[:5],
            "end_time": str(subject.get("end_time") or "")[:5],
            "late_after_minutes": subject.get("late_after_minutes") or 0
        }), 200
    except Exception:
        current_app.logger.exception("Unable to retrieve current subject")
        return jsonify({"success": False, "message": "ไม่สามารถดึงข้อมูลวิชาปัจจุบันได้"}), 500


# =========================================================
# GET: Active Semester for CheckIn
# =========================================================

@checkin_bp.route("/api/checkin/semester", methods=["GET"])
def api_checkin_semester():
    try:
        semester = get_active_semester()
        if not semester:
            return jsonify({"success": True, "active": False, "semester": None}), 200
        today = datetime.now(THAI_TZ).date()
        is_in_period = semester["start_date"] <= today <= semester["end_date"]
        return jsonify({
            "success": True,
            "active": True,
            "in_period": is_in_period,
            "semester": {
                "id": semester["id"],
                "semester_name": semester["semester_name"],
                "start_date": semester["start_date"].isoformat(),
                "end_date": semester["end_date"].isoformat()
            }
        }), 200
    except Exception:
        current_app.logger.exception("Unable to retrieve check-in semester")
        return jsonify({"success": False, "message": "ไม่สามารถดึงข้อมูลภาคเรียนได้"}), 500


# =========================================================
# Scanner Agent: Get registered fingerprint templates
# =========================================================

@checkin_bp.route("/api/checkin/fingerprint-templates", methods=["GET"])
def api_fingerprint_templates():
    if not require_scanner_agent():
        return jsonify({"success": False, "message": "Scanner Agent authentication failed"}), 401
    try:
        response = (
            execute_with_retry(supabase.table("users")
            .select(
                "id, fingerprint_id, fingerprint_template, "
                "fingerprint_id_backup, fingerprint_template_backup"
            )
            .or_(
                "fingerprint_template.not.is.null,"
                "fingerprint_template_backup.not.is.null"
            ))
        )

        templates = []
        for row in response.data or []:
            user_id = row.get("id")

            # Keep both enrolled fingerprints linked to the same user.
            fingerprint_pairs = (
                (
                    row.get("fingerprint_id") or user_id,
                    row.get("fingerprint_template"),
                    "primary"
                ),
                (
                    row.get("fingerprint_id_backup"),
                    row.get("fingerprint_template_backup"),
                    "backup"
                )
            )

            for fingerprint_id, template, fingerprint_type in fingerprint_pairs:
                if not template or fingerprint_id is None:
                    continue

                try:
                    numeric_id = int(fingerprint_id)
                    if numeric_id < 0:
                        raise ValueError("Fingerprint ID must not be negative")
                except (TypeError, ValueError):
                    current_app.logger.warning(
                        "Invalid %s fingerprint_id for user id=%s",
                        fingerprint_type,
                        user_id
                    )
                    continue

                templates.append({
                    "user_id": user_id,
                    "fingerprint_id": numeric_id,
                    "fingerprint_type": fingerprint_type,
                    "template": template
                })
        return jsonify({"success": True, "templates": templates, "count": len(templates)}), 200
    except Exception:
        current_app.logger.exception("Unable to retrieve fingerprint templates")
        return jsonify({"success": False, "message": "ไม่สามารถโหลดข้อมูลลายนิ้วมือได้"}), 500


# =========================================================
# Scanner Agent: Record a successful fingerprint match
# =========================================================

@checkin_bp.route("/api/checkin/record", methods=["POST"])
def api_record_checkin():
    if not require_scanner_agent():
        return jsonify({"success": False, "message": "Scanner Agent authentication failed"}), 401

    payload = request.get_json(silent=True) or {}
    try:
        fingerprint_id = str(int(payload.get("fingerprint_id")))
    except (TypeError, ValueError):
        return jsonify({"success": False, "message": "fingerprint_id ไม่ถูกต้อง"}), 400

    try:
        # A matched scanner ID can belong to either the primary or backup
        # fingerprint column. Both resolve to the same users.id.
        user_response = (
            execute_with_retry(supabase.table("users")
            .select(
                "id, student_id, full_name, department, "
                "fingerprint_id, fingerprint_id_backup"
            )
            .eq("fingerprint_id", fingerprint_id)
            .limit(1))
        )

        if not user_response.data:
            user_response = (
                execute_with_retry(supabase.table("users")
                .select(
                    "id, student_id, full_name, department, "
                    "fingerprint_id, fingerprint_id_backup"
                )
                .eq("fingerprint_id_backup", fingerprint_id)
                .limit(1))
            )

        if not user_response.data:
            return jsonify({
                "success": False,
                "message": "ไม่พบผู้ใช้ที่ตรงกับลายนิ้วมือนี้"
            }), 404

        user = user_response.data[0]
        now = datetime.now(THAI_TZ)
        semester = get_active_semester()
        subject = get_current_subject() if semester else None

        if subject:
            # Enrollment is the source of truth. Section is stored as text.
            subject_section = str(subject.get("section_name") or "").strip()

            if not subject_section:
                current_app.logger.error(
                    "Current subject id=%s has no section_name",
                    subject.get("id")
                )
                return jsonify({
                    "success": False,
                    "matched": True,
                    "enrollment_required": True,
                    "message": "ไม่สามารถเช็คชื่อได้ เนื่องจากรายวิชายังไม่ได้กำหนด Section"
                }), 409

            enrollment_response = (
                execute_with_retry(supabase.table("subject_students")
                .select("id, section_name")
                .eq("student_id", user["id"])
                .eq("subject_id", subject["id"])
                .limit(1))
            )
            enrollment_rows = enrollment_response.data or []

            if not enrollment_rows:
                return jsonify({
                    "success": False,
                    "matched": True,
                    "not_enrolled": True,
                    "message": (
                        f"ไม่สามารถเช็คชื่อได้ เนื่องจากไม่มีรายชื่อในวิชา "
                        f"{subject.get('code') or ''} Section {subject_section}"
                    )
                }), 403

            enrolled_section = str(
                enrollment_rows[0].get("section_name") or ""
            ).strip()

            if enrolled_section != subject_section:
                return jsonify({
                    "success": False,
                    "matched": True,
                    "section_mismatch": True,
                    "message": (
                        f"ไม่สามารถเช็คชื่อได้ เนื่องจากลงทะเบียน Section "
                        f"{enrolled_section or '-'} แต่รายวิชานี้เป็น Section "
                        f"{subject_section}"
                    )
                }), 403

        if subject:
            start_time = parse_subject_start_time(subject.get("start_time"))
            late_after = int(subject.get("late_after_minutes") or 0)
            late_time = (
                datetime.combine(now.date(), start_time) + timedelta(minutes=late_after)
                if start_time else None
            )
            status = "late" if late_time and now.replace(tzinfo=None) > late_time else "on_time"
            subject_id = subject.get("id")
        else:
            status = "no_class"
            subject_id = None

        # Prevent duplicate check-ins for the same user and subject on the same Thai date.
        day_start = datetime.combine(now.date(), datetime.min.time(), tzinfo=THAI_TZ)
        day_end = datetime.combine(now.date(), datetime.max.time(), tzinfo=THAI_TZ)
        duplicate_query = (
            supabase.table("scan_logs")
            .select("id, scanned_at, status")
            .eq("user_id", user["id"])
            .gte("scanned_at", day_start.isoformat())
            .lte("scanned_at", day_end.isoformat())
        )
        if subject_id is not None:
            duplicate_query = duplicate_query.eq("subject_id", subject_id)
        else:
            duplicate_query = duplicate_query.is_("subject_id", "null")
        duplicate = execute_with_retry(duplicate_query.limit(1))

        if duplicate.data:
            existing = duplicate.data[0]
            return jsonify({
                "success": True,
                "already_checked_in": True,
                "message": "บันทึกเวลาเข้าเรียนแล้วในวันนี้",
                "user": {
                    "id": user["id"], "student_id": user.get("student_id"),
                    "full_name": user.get("full_name"), "department": user.get("department")
                },
                "attendance": {
                    "status": existing.get("status"),
                    "scanned_at": existing.get("scanned_at"),
                    "subject_id": subject_id
                }
            }), 200

        insert_data = {
            "user_id": user["id"],
            "fingerprint_id": fingerprint_id,
            "subject_id": subject_id,
            "semester_id": semester.get("id") if semester else None,
            "scanned_at": now.isoformat(),
            "status": status
        }
        insert_response = supabase.table("scan_logs").insert(insert_data).execute()
        saved = (insert_response.data or [{}])[0]

        return jsonify({
            "success": True,
            "already_checked_in": False,
            "message": "เช็คชื่อสำเร็จ" if status in ("on_time", "late") else "บันทึกการสแกนแล้ว ขณะนี้ไม่มีรายวิชาที่กำลังเรียน",
            "user": {
                "id": user["id"], "student_id": user.get("student_id"),
                "full_name": user.get("full_name"), "department": user.get("department")
            },
            "attendance": {
                "id": saved.get("id"),
                "status": status,
                "scanned_at": saved.get("scanned_at") or now.isoformat(),
                "subject_id": subject_id,
                "subject_name": subject.get("name") if subject else None
            }
        }), 200
    except Exception:
        current_app.logger.exception("Unable to record fingerprint check-in")
        return jsonify({"success": False, "message": "ไม่สามารถบันทึกเวลาเข้าเรียนได้"}), 500


# =========================================================
# GET: Recent Scan Logs
# =========================================================

@checkin_bp.route("/api/scans/recent", methods=["GET"])
def api_recent_scans():
    try:
        limit = request.args.get("limit", default=50, type=int)
        limit = max(1, min(limit, 100))
        statistics = get_attendance_statistics()
        response = (
            execute_with_retry(supabase.table("scan_logs")
            .select("""
                id, user_id, scanned_at, status, fingerprint_id, subject_id,
                users (student_id, full_name, department),
                subjects (id, code, name)
            """)
            .order("scanned_at", desc=True)
            .limit(limit))
        )
        rows = []
        for row in response.data or []:
            user = row.get("users") or {}
            subject = row.get("subjects") or {}
            user_id = row.get("user_id")
            subject_id = row.get("subject_id")
            stats = statistics.get((str(user_id), str(subject_id)), {
                "attended_count": 0, "absent_count": 0
            })
            rows.append({
                "id": row.get("id"),
                "scanned_at": row.get("scanned_at"),
                "status": row.get("status"),
                "fingerprint_id": row.get("fingerprint_id"),
                "user_id": user_id,
                "student_id": user.get("student_id"),
                "full_name": user.get("full_name"),
                "department": user.get("department"),
                "subject_id": subject_id,
                "subject_code": subject.get("code"),
                "subject_name": subject.get("name"),
                "attended_count": stats["attended_count"],
                "absent_count": stats["absent_count"]
            })
        return jsonify(rows), 200
    except Exception:
        current_app.logger.exception("Unable to retrieve recent scans")
        return jsonify({"success": False, "message": "ไม่สามารถดึงรายการสแกนล่าสุดได้"}), 500
# =========================================================
# GET: My Attendance History
# =========================================================

@checkin_bp.route("/api/attendance/history", methods=["GET"])
def api_my_attendance_history():
    try:
        search_type = str(request.args.get("type") or "").strip().lower()
        search_value = str(request.args.get("value") or "").strip()

        allowed_types = ("email", "student_id", "full_name")

        if search_type not in allowed_types or not search_value:
            return jsonify({
                "success": False,
                "message": "กรุณาเลือกประเภทและกรอกข้อมูลสำหรับค้นหา"
            }), 400

        # ค้นหาข้อมูลผู้ใช้
        users_query = (
            supabase.table("users")
            .select("id, student_id, full_name, email, department")
        )

        if search_type == "email":
            users_query = users_query.ilike("email", search_value)
        elif search_type == "student_id":
            users_query = users_query.eq("student_id", search_value)
        else:
            # ค้นหาชื่อ-นามสกุลแบบไม่สนใจตัวพิมพ์เล็ก/ใหญ่
            users_query = users_query.ilike("full_name", search_value)

        user_response = execute_with_retry(users_query.limit(2))
        matched_users = user_response.data or []

        if not matched_users:
            return jsonify({
                "success": False,
                "message": "ไม่พบข้อมูลนักศึกษา"
            }), 404

        # กรณีชื่อซ้ำ ไม่แสดงประวัติแบบสุ่ม
        if len(matched_users) > 1:
            return jsonify({
                "success": False,
                "message": "พบชื่อซ้ำในระบบ กรุณาค้นหาด้วย Email หรือ Student ID"
            }), 409

        user = matched_users[0]

        # ดึงประวัติการเช็คชื่อของผู้ใช้
        logs_response = (
            execute_with_retry(supabase.table("scan_logs")
            .select("""
                id,
                user_id,
                scanned_at,
                status,
                fingerprint_id,
                subject_id,
                subjects (
                    id,
                    code,
                    name
                )
            """)
            .eq("user_id", user["id"])
            .order("scanned_at", desc=True)
            .limit(500))
        )

        history = []

        for row in logs_response.data or []:
            subject = row.get("subjects") or {}

            history.append({
                "id": row.get("id"),
                "scanned_at": row.get("scanned_at"),
                "status": row.get("status"),
                "fingerprint_id": row.get("fingerprint_id"),
                "subject_id": row.get("subject_id"),
                "subject_code": subject.get("code"),
                "subject_name": subject.get("name")
            })

        on_time_count = sum(
            1 for item in history if item["status"] == "on_time"
        )
        late_count = sum(
            1 for item in history if item["status"] == "late"
        )

        return jsonify({
            "success": True,
            "user": {
                "id": user.get("id"),
                "student_id": user.get("student_id"),
                "full_name": user.get("full_name"),
                "email": user.get("email"),
                "department": user.get("department")
            },
            "statistics": {
                "total": len(history),
                "on_time": on_time_count,
                "late": late_count
            },
            "history": history
        }), 200

    except Exception:
        current_app.logger.exception(
            "Unable to retrieve attendance history"
        )
        return jsonify({
            "success": False,
            "message": "ไม่สามารถดึงประวัติการเข้าเรียนได้"
        }), 500

# =========================================================
# Helper: Get Attendance Statistics
# =========================================================

def get_attendance_statistics():
    now = datetime.now(THAI_TZ)
    today = now.date()
    semester_range = get_semester_date_range()
    if not semester_range:
        return {}
    semester_start, semester_end = semester_range
    statistics_end = min(today, semester_end)
    if today < semester_start:
        return {}

    subjects_response = execute_with_retry(supabase.table("subjects").select(
        "id, section_name, class_days, end_time"
    ))
    subjects = subjects_response.data or []

    # ดึง Section ของนักศึกษาแยกตามรายวิชา
    enrollments_response = (
        execute_with_retry(supabase.table("subject_students")
        .select("student_id, subject_id, section_name"))
    )
    enrollments = enrollments_response.data or []

    start_datetime = datetime.combine(semester_start, datetime.min.time(), tzinfo=THAI_TZ)
    end_datetime = datetime.combine(statistics_end, datetime.max.time(), tzinfo=THAI_TZ)

    scan_logs = []
    offset = 0
    page_size = 1000
    while True:
        response = (
            execute_with_retry(supabase.table("scan_logs")
            .select("user_id, subject_id, scanned_at, status")
            .gte("scanned_at", start_datetime.isoformat())
            .lte("scanned_at", end_datetime.isoformat())
            .order("scanned_at", desc=False)
            .range(offset, offset + page_size - 1))
        )
        batch = response.data or []
        scan_logs.extend(batch)
        if len(batch) < page_size:
            break
        offset += page_size

    attended_dates = {}
    for log in scan_logs:
        if log.get("status") not in ("on_time", "late"):
            continue
        user_id = log.get("user_id")
        subject_id = log.get("subject_id")
        scanned_at = log.get("scanned_at")
        if user_id is None or subject_id is None or not scanned_at:
            continue
        try:
            scanned_datetime = datetime.fromisoformat(str(scanned_at).replace("Z", "+00:00"))
            if scanned_datetime.tzinfo is None:
                scanned_datetime = scanned_datetime.replace(tzinfo=THAI_TZ)
            scanned_date = scanned_datetime.astimezone(THAI_TZ).date()
        except (ValueError, TypeError):
            continue
        key = (str(user_id), str(subject_id))
        attended_dates.setdefault(key, set()).add(scanned_date)

    statistics = {}
    for subject in subjects:
        subject_id = subject.get("id")
        section_name = subject.get("section_name")
        class_days = normalize_class_days(subject.get("class_days"))
        end_time = parse_subject_end_time(subject.get("end_time"))
        if not class_days or not end_time:
            continue
        class_dates = set()
        current_date = semester_start
        while current_date <= statistics_end:
            weekday = current_date.strftime("%A")
            if weekday in class_days:
                is_past_class = current_date < today
                if current_date == today:
                    is_past_class = now.time().replace(tzinfo=None) >= end_time
                if is_past_class:
                    class_dates.add(current_date)
            current_date += timedelta(days=1)

        subject_enrollments = [
            enrollment for enrollment in enrollments
            if str(enrollment.get("subject_id")) == str(subject_id)
            and str(enrollment.get("section_name") or "").strip()
                == str(section_name or "").strip()
        ]

        for enrollment in subject_enrollments:
            user_id = enrollment.get("student_id")
            key = (str(user_id), str(subject_id))
            attended = attended_dates.get(key, set()).intersection(class_dates)

            statistics[key] = {
                "attended_count": len(attended),
                "absent_count": len(class_dates) - len(attended)
            }
    return statistics

def get_student_attendance_summary(user_id, enrollments, subjects_by_id):
    now = datetime.now(THAI_TZ)
    today = now.date()

    semester_range = get_semester_date_range()

    empty_summary = {
        "total": {
            "on_time": 0,
            "late": 0,
            "absent": 0
        },
        "subjects": []
    }

    if not semester_range:
        return empty_summary

    semester_start, semester_end = semester_range
    statistics_end = min(today, semester_end)

    if today < semester_start:
        return empty_summary

    subject_ids = list({
        row.get("subject_id")
        for row in enrollments
        if row.get("subject_id") is not None
    })

    if not subject_ids:
        return empty_summary

    # ดึง Scan Logs เฉพาะนักศึกษาคนนี้และเฉพาะรายวิชาที่ลงทะเบียน
    start_datetime = datetime.combine(
        semester_start,
        datetime.min.time(),
        tzinfo=THAI_TZ
    )

    end_datetime = datetime.combine(
        statistics_end,
        datetime.max.time(),
        tzinfo=THAI_TZ
    )

    scan_logs = []
    offset = 0
    page_size = 1000

    while True:
        response = execute_with_retry(
            supabase.table("scan_logs")
            .select("subject_id, scanned_at, status")
            .eq("user_id", user_id)
            .in_("subject_id", subject_ids)
            .gte("scanned_at", start_datetime.isoformat())
            .lte("scanned_at", end_datetime.isoformat())
            .order("scanned_at", desc=False)
            .range(offset, offset + page_size - 1)
        )

        batch = response.data or []
        scan_logs.extend(batch)

        if len(batch) < page_size:
            break

        offset += page_size

    # เก็บวันที่เข้าเรียนแยกตามวิชาและสถานะ
    attendance_by_subject = {}

    for log in scan_logs:
        status = log.get("status")

        if status not in ("on_time", "late"):
            continue

        scanned_at = log.get("scanned_at")

        if not scanned_at:
            continue

        try:
            scanned_datetime = datetime.fromisoformat(
                str(scanned_at).replace("Z", "+00:00")
            )

            if scanned_datetime.tzinfo is None:
                scanned_datetime = scanned_datetime.replace(
                    tzinfo=THAI_TZ
                )

            scanned_date = scanned_datetime.astimezone(
                THAI_TZ
            ).date()

        except (ValueError, TypeError):
            continue

        subject_id = str(log.get("subject_id"))

        if subject_id not in attendance_by_subject:
            attendance_by_subject[subject_id] = {
                "on_time": set(),
                "late": set()
            }

        attendance_by_subject[subject_id][status].add(
            scanned_date
        )

    summary = {
        "total": {
            "on_time": 0,
            "late": 0,
            "absent": 0
        },
        "subjects": []
    }

    for enrollment in enrollments:
        subject_id = enrollment.get("subject_id")
        subject = subjects_by_id.get(str(subject_id))

        if not subject:
            continue

        # ตรวจสอบ Section ให้ตรงกับข้อมูลการลงทะเบียน
        enrolled_section = str(
            enrollment.get("section_name") or ""
        ).strip()

        subject_section = str(
            subject.get("section_name") or ""
        ).strip()

        if enrolled_section != subject_section:
            continue

        class_days = normalize_class_days(
            subject.get("class_days")
        )

        end_time = parse_subject_end_time(
            subject.get("end_time")
        )

        if not class_days or not end_time:
            continue

        # สร้างวันที่มีเรียนและผ่านเวลาเลิกเรียนแล้ว
        class_dates = set()
        current_date = semester_start

        while current_date <= statistics_end:
            weekday = current_date.strftime("%A")

            if weekday in class_days:
                is_past_class = current_date < today

                if current_date == today:
                    is_past_class = (
                        now.time().replace(tzinfo=None) >= end_time
                    )

                if is_past_class:
                    class_dates.add(current_date)

            current_date += timedelta(days=1)

        subject_key = str(subject_id)

        attendance = attendance_by_subject.get(
            subject_key,
            {
                "on_time": set(),
                "late": set()
            }
        )

        on_time_dates = attendance["on_time"].intersection(
            class_dates
        )

        late_dates = attendance["late"].intersection(
            class_dates
        )

        # วันเดียวกันนับเป็นการเข้าเรียนเพียงครั้งเดียว
        attended_dates = on_time_dates.union(late_dates)

        on_time_count = len(on_time_dates - late_dates)
        late_count = len(late_dates)
        absent_count = len(class_dates - attended_dates)

        subject_summary = {
            "subject_id": subject.get("id"),
            "code": subject.get("code"),
            "name": subject.get("name"),
            "section_name": enrolled_section,
            "on_time": on_time_count,
            "late": late_count,
            "absent": absent_count
        }

        summary["subjects"].append(subject_summary)

        summary["total"]["on_time"] += on_time_count
        summary["total"]["late"] += late_count
        summary["total"]["absent"] += absent_count

    return summary

# =========================================================
# Scanner Agent: Verify student identity and enrollment
# Does NOT create scan_logs or attendance records.
# =========================================================

@checkin_bp.route("/api/checkin/verify-student", methods=["POST"])
def api_verify_student():
    if not require_scanner_agent():
        return jsonify({"success": False, "message": "Scanner Agent authentication failed"}), 401

    payload = request.get_json(silent=True) or {}
    try:
        fingerprint_id = str(int(payload.get("fingerprint_id")))
    except (TypeError, ValueError):
        return jsonify({"success": False, "message": "fingerprint_id ไม่ถูกต้อง"}), 400

    try:
        user_response = (
            execute_with_retry(supabase.table("users")
            .select(
                "id, student_id, full_name, email, department, "
                "group_id, fingerprint_id, fingerprint_id_backup"
            )
            .eq("fingerprint_id", fingerprint_id)
            .limit(1))
        )

        if not user_response.data:
            user_response = (
                execute_with_retry(supabase.table("users")
                .select(
                    "id, student_id, full_name, email, department, "
                    "group_id, fingerprint_id, fingerprint_id_backup"
                )
                .eq("fingerprint_id_backup", fingerprint_id)
                .limit(1))
            )

        # The primary template endpoint falls back to users.id when
        # fingerprint_id is NULL, so support that same legacy mapping here.
        if not user_response.data:
            user_response = (
                execute_with_retry(supabase.table("users")
                .select(
                    "id, student_id, full_name, email, department, "
                    "group_id, fingerprint_id, fingerprint_id_backup"
                )
                .eq("id", fingerprint_id)
                .limit(1))
            )

        if not user_response.data:
            return jsonify({
                "success": False,
                "matched": False,
                "message": "ไม่พบข้อมูลนักศึกษาที่ตรงกับลายนิ้วมือนี้"
            }), 404

        user = user_response.data[0]
        group_name = None
        if user.get("group_id") is not None:
            group_response = (
                execute_with_retry(supabase.table("groups")
                .select("name")
                .eq("id", user["group_id"])
                .limit(1))
            )
            if group_response.data:
                group_name = group_response.data[0].get("name")

        enrollment_response = (
            execute_with_retry(supabase.table("subject_students")
            .select("id, subject_id, section_name, created_at")
            .eq("student_id", user["id"])
            .order("created_at", desc=False))
        )
        enrollments = enrollment_response.data or []
        subject_ids = list({
            row.get("subject_id")
            for row in enrollments
            if row.get("subject_id") is not None
        })

        subjects_by_id = {}
        if subject_ids:
            subjects_response = (
                execute_with_retry(supabase.table("subjects")
                .select("id, code, name, section_name, class_days, start_time, end_time")
                .in_("id", subject_ids))
            )
            subjects_by_id = {
                str(row["id"]): row
                for row in (subjects_response.data or [])
            }

        registered_subjects = []
        for enrollment in enrollments:
            subject = subjects_by_id.get(str(enrollment.get("subject_id")))
            if not subject:
                continue
            registered_subjects.append({
                "enrollment_id": enrollment.get("id"),
                "subject_id": subject.get("id"),
                "code": subject.get("code"),
                "name": subject.get("name"),
                "section_name": enrollment.get("section_name"),
                "subject_section_name": subject.get("section_name"),
                "class_days": subject.get("class_days") or [],
                "start_time": subject.get("start_time"),
                "end_time": subject.get("end_time"),
                "enrolled_at": enrollment.get("created_at"),
                "section_matches": (
                    str(enrollment.get("section_name") or "").strip()
                    == str(subject.get("section_name") or "").strip()
                )
            })

        attendance_summary = get_student_attendance_summary(
            user_id=user["id"],
            enrollments=enrollments,
            subjects_by_id=subjects_by_id
        )

        return jsonify({
            "success": True,
            "matched": True,
            "user": {
                "id": user.get("id"),
                "student_id": user.get("student_id"),
                "full_name": user.get("full_name"),
                "email": user.get("email"),
                "department": user.get("department"),
                "group_id": user.get("group_id"),
                "group_name": group_name,
                "has_primary_fingerprint": bool(user.get("fingerprint_id")),
                "has_backup_fingerprint": bool(user.get("fingerprint_id_backup"))
            },
            "subjects": registered_subjects,
            "subject_count": len(registered_subjects),
            "attendance_summary": attendance_summary
        }), 200

    except Exception:
        current_app.logger.exception("Unable to verify student fingerprint")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถดึงข้อมูลนักศึกษาได้"
        }), 500
