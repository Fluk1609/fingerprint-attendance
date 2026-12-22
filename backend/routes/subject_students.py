from flask import Blueprint, jsonify, request, current_app
from io import BytesIO
from openpyxl import load_workbook
import re
from config.database import supabase
from services.admin_auth import admin_required

subject_students_bp = Blueprint("subject_students", __name__)


@subject_students_bp.route("/api/subjects/<int:subject_id>/students", methods=["GET"])
@admin_required
def get_subject_students(subject_id):
    try:
        subject_response = (
            supabase.table("subjects")
            .select("id, code, name, section_name")
            .eq("id", subject_id)
            .limit(1)
            .execute()
        )
        if not subject_response.data:
            return jsonify({"success": False, "message": "ไม่พบรายวิชา"}), 404

        enrollments_response = (
            supabase.table("subject_students")
            .select("id, student_id, subject_id, section_name, created_at")
            .eq("subject_id", subject_id)
            .order("id")
            .execute()
        )
        enrollments = enrollments_response.data or []
        student_ids = [item["student_id"] for item in enrollments]
        users_by_id = {}

        if student_ids:
            users_response = (
                supabase.table("users")
                .select("id, student_no, student_id, prefix, first_name, last_name, full_name, email, department, group_id")
                .in_("id", student_ids)
                .execute()
            )
            users_by_id = {item["id"]: item for item in (users_response.data or [])}

        groups_response = supabase.table("groups").select("id, name").execute()
        group_map = {item["id"]: item["name"] for item in (groups_response.data or [])}

        result = []
        for enrollment in enrollments:
            student = users_by_id.get(enrollment["student_id"], {})
            result.append({
                **enrollment,
                "student": {
                    **student,
                    "group_name": group_map.get(student.get("group_id"), "-")
                }
            })

        return jsonify({"success": True, "subject": subject_response.data[0], "students": result}), 200
    except Exception:
        current_app.logger.exception("Unable to retrieve subject students")
        return jsonify({"success": False, "message": "ไม่สามารถโหลดรายชื่อนักศึกษาได้"}), 500


@subject_students_bp.route("/api/subjects/<int:subject_id>/students", methods=["POST"])
@admin_required
def add_subject_students(subject_id):
    payload = request.get_json(silent=True) or {}
    raw_ids = payload.get("student_ids")
    if not isinstance(raw_ids, list) or not raw_ids:
        return jsonify({"success": False, "message": "กรุณาเลือกนักศึกษาอย่างน้อย 1 คน"}), 400

    try:
        subject_response = (
            supabase.table("subjects")
            .select("id, code, section_name")
            .eq("id", subject_id)
            .limit(1)
            .execute()
        )
        if not subject_response.data:
            return jsonify({"success": False, "message": "ไม่พบรายวิชา"}), 404

        section_name = str(subject_response.data[0].get("section_name") or "").strip()
        if not section_name:
            return jsonify({"success": False, "message": "รายวิชานี้ยังไม่ได้กำหนด Section"}), 400

        student_ids = []
        for value in raw_ids:
            try:
                student_id = int(value)
            except (TypeError, ValueError):
                return jsonify({"success": False, "message": "รหัสนักศึกษาไม่ถูกต้อง"}), 400
            if student_id not in student_ids:
                student_ids.append(student_id)

        users_response = (
            supabase.table("users")
            .select("id")
            .in_("id", student_ids)
            .execute()
        )
        valid_ids = {item["id"] for item in (users_response.data or [])}
        if valid_ids != set(student_ids):
            return jsonify({"success": False, "message": "พบนักศึกษาบางรายการที่ไม่มีอยู่ในระบบ"}), 404

        existing_response = (
            supabase.table("subject_students")
            .select("student_id")
            .eq("subject_id", subject_id)
            .in_("student_id", student_ids)
            .execute()
        )
        existing_ids = {item["student_id"] for item in (existing_response.data or [])}
        new_ids = [student_id for student_id in student_ids if student_id not in existing_ids]
        if not new_ids:
            return jsonify({"success": False, "message": "นักศึกษาที่เลือกลงทะเบียนในรายวิชานี้แล้ว"}), 409

        rows = [
            {"student_id": student_id, "subject_id": subject_id, "section_name": section_name}
            for student_id in new_ids
        ]
        inserted = supabase.table("subject_students").insert(rows).execute()
        return jsonify({
            "success": True,
            "message": f"เพิ่มนักศึกษาสำเร็จ {len(inserted.data or [])} คน",
            "inserted": len(inserted.data or [])
        }), 201
    except Exception:
        current_app.logger.exception("Unable to add subject students")
        return jsonify({"success": False, "message": "ไม่สามารถเพิ่มนักศึกษาเข้ารายวิชาได้"}), 500


@subject_students_bp.route("/api/subjects/<int:subject_id>/students/import-excel", methods=["POST"])
@admin_required
def import_subject_students_excel(subject_id):
    """Import student IDs from column B, starting at Excel row 9.

    Only existing users are enrolled. Missing users and existing enrollments are skipped.
    """
    uploaded_file = request.files.get("file")
    if not uploaded_file or not uploaded_file.filename:
        return jsonify({"success": False, "message": "กรุณาเลือกไฟล์ Excel"}), 400
    if not uploaded_file.filename.lower().endswith(".xlsx"):
        return jsonify({"success": False, "message": "รองรับเฉพาะไฟล์ .xlsx"}), 400

    def normalize_student_id(value):
        if value is None:
            return ""
        return re.sub(r"[^0-9a-zA-Z]", "", str(value)).upper()

    try:
        subject_response = (
            supabase.table("subjects")
            .select("id, code, section_name")
            .eq("id", subject_id)
            .limit(1)
            .execute()
        )
        if not subject_response.data:
            return jsonify({"success": False, "message": "ไม่พบรายวิชา"}), 404

        section_name = str(subject_response.data[0].get("section_name") or "").strip()
        if not section_name:
            return jsonify({"success": False, "message": "รายวิชานี้ยังไม่ได้กำหนด Section"}), 400

        workbook = load_workbook(BytesIO(uploaded_file.read()), read_only=True, data_only=True)
        worksheet = workbook.active
        excel_ids = []
        seen_excel_ids = set()
        for row in worksheet.iter_rows(min_row=9, min_col=2, max_col=2, values_only=True):
            raw_id = row[0]
            normalized = normalize_student_id(raw_id)
            if normalized and normalized not in seen_excel_ids:
                seen_excel_ids.add(normalized)
                excel_ids.append(normalized)
        workbook.close()

        if not excel_ids:
            return jsonify({"success": False, "message": "ไม่พบรหัสนักศึกษาตั้งแต่แถวที่ 9 เป็นต้นไป"}), 400

        users_response = (
            supabase.table("users")
            .select("id, student_id")
            .execute()
        )
        users_by_student_id = {
            normalize_student_id(user.get("student_id")): user["id"]
            for user in (users_response.data or [])
            if normalize_student_id(user.get("student_id"))
        }

        matched_ids = []
        missing_count = 0
        for excel_id in excel_ids:
            user_id = users_by_student_id.get(excel_id)
            if user_id is None:
                missing_count += 1
            else:
                matched_ids.append(user_id)

        # Import-only rule: a student may be in only one Section of the same
        # course code. Keep the normal manual-add endpoint unchanged.
        target_subject = subject_response.data[0]
        target_code = str(target_subject.get("code") or "").strip().casefold()
        all_subjects_response = (
            supabase.table("subjects")
            .select("id, code, section_name")
            .execute()
        )
        same_course_subjects = [
            item for item in (all_subjects_response.data or [])
            if str(item.get("code") or "").strip().casefold() == target_code
        ]
        same_course_subject_ids = [item["id"] for item in same_course_subjects]
        subject_by_id = {item["id"]: item for item in same_course_subjects}

        existing_by_student = {}
        if matched_ids and same_course_subject_ids:
            existing_response = (
                supabase.table("subject_students")
                .select("student_id, subject_id, section_name")
                .in_("subject_id", same_course_subject_ids)
                .in_("student_id", list(set(matched_ids)))
                .execute()
            )
            for enrollment in (existing_response.data or []):
                existing_by_student.setdefault(enrollment["student_id"], enrollment)

        new_ids = []
        already_enrolled_count = 0
        other_section = []
        for user_id in dict.fromkeys(matched_ids):
            existing = existing_by_student.get(user_id)
            if not existing:
                new_ids.append(user_id)
            elif existing.get("subject_id") == subject_id:
                already_enrolled_count += 1
            else:
                existing_subject = subject_by_id.get(existing.get("subject_id"), {})
                other_section.append({
                    "student_id": next((key for key, value in users_by_student_id.items() if value == user_id), ""),
                    "section_name": existing.get("section_name") or existing_subject.get("section_name") or "-",
                })

        inserted_count = 0
        if new_ids:
            rows = [
                {"student_id": user_id, "subject_id": subject_id, "section_name": section_name}
                for user_id in new_ids
            ]
            inserted_response = supabase.table("subject_students").insert(rows).execute()
            inserted_count = len(inserted_response.data or [])

        return jsonify({
            "success": True,
            "message": "นำเข้ารายชื่อนักศึกษาเรียบร้อย",
            "total_in_file": len(excel_ids),
            "inserted": inserted_count,
            "not_found": missing_count,
            "already_enrolled": already_enrolled_count,
            "other_section_count": len(other_section),
            "other_section": other_section,
        }), 200
    except Exception:
        current_app.logger.exception("Unable to import subject students from Excel")
        return jsonify({"success": False, "message": "ไม่สามารถนำเข้ารายชื่อนักศึกษาจาก Excel ได้"}), 500


@subject_students_bp.route("/api/subjects/<int:subject_id>/students/<int:enrollment_id>", methods=["DELETE"])
@admin_required
def remove_subject_student(subject_id, enrollment_id):
    try:
        response = (
            supabase.table("subject_students")
            .delete()
            .eq("id", enrollment_id)
            .eq("subject_id", subject_id)
            .execute()
        )
        if not response.data:
            return jsonify({"success": False, "message": "ไม่พบรายการลงทะเบียน"}), 404
        return jsonify({"success": True, "message": "นำรายชื่อนักศึกษาออกจากรายวิชาสำเร็จ"}), 200
    except Exception:
        current_app.logger.exception("Unable to remove subject student")
        return jsonify({"success": False, "message": "ไม่สามารถนำรายชื่อนักศึกษาออกได้"}), 500
