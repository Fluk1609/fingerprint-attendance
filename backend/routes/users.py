from services.admin_auth import admin_required
import re
import os
import secrets
import base64
import binascii
from flask import Blueprint, jsonify, request, current_app
from datetime import datetime, timezone, timedelta
from config.database import supabase
from openpyxl import load_workbook

users_bp = Blueprint("users", __name__)


@users_bp.route("/api/users", methods=["GET"])
def get_users():
    try:
        all_users = []
        page_size = 1000
        offset = 0

        while True:
            response = (
                supabase.table("users")
                .select("""
                    id,
                    student_no,
                    student_id,
                    prefix,
                    first_name,
                    last_name,
                    full_name,
                    email,
                    department,
                    fingerprint_id,
                    fingerprint_id_backup,
                    group_id,
                    created_at
                """)
                .order("student_id", desc=False)
                .range(offset, offset + page_size - 1)
                .execute()
            )

            batch = response.data or []
            all_users.extend(batch)

            if len(batch) < page_size:
                break

            offset += page_size

        groups_response = (
            supabase.table("groups")
            .select("id, name")
            .order("name")
            .execute()
        )

        group_map = {
            str(group["id"]): group["name"]
            for group in (groups_response.data or [])
        }

        for user in all_users:
            user["group_name"] = group_map.get(
                str(user.get("group_id")),
                "-"
            )

        return jsonify(all_users), 200

    except Exception:
        current_app.logger.exception("Unable to retrieve users")
        return jsonify({
            "success": False,
            "message": "Unable to retrieve users"
        }), 500


@users_bp.route("/api/groups", methods=["GET"])
def get_groups():
    try:
        response = (
            supabase.table("groups")
            .select("id, name")
            .order("name")
            .execute()
        )
        return jsonify(response.data or []), 200
    except Exception:
        current_app.logger.exception("Unable to retrieve groups")
        return jsonify({
            "success": False,
            "message": "Unable to retrieve groups"
        }), 500


@users_bp.route("/api/sections", methods=["GET"])
def get_sections():
    try:
        response = (
            supabase.table("sections")
            .select("id, name")
            .order("name")
            .execute()
        )

        return jsonify(response.data or []), 200

    except Exception:
        current_app.logger.exception("Unable to retrieve sections")
        return jsonify({
            "success": False,
            "message": "Unable to retrieve sections"
        }), 500


@users_bp.route("/api/users", methods=["POST"])
@admin_required
def create_user():
    payload = request.get_json(silent=True) or {}
    student_no = payload.get("student_no")
    prefix = str(payload.get("prefix") or "").strip()
    first_name = str(payload.get("first_name") or "").strip()
    last_name = str(payload.get("last_name") or "").strip()
    student_id = str(payload.get("student_id") or "").strip()
    full_name = str(payload.get("full_name") or "").strip()
    email = str(payload.get("email") or "").strip().lower() or None
    department = str(payload.get("department") or "").strip()
    fingerprint_id_raw = payload.get("fingerprint_id")
    fingerprint_id = (
        str(fingerprint_id_raw).strip()
        if fingerprint_id_raw not in (None, "")
        else None
    )
    group_id_raw = payload.get("group_id")

    # ข้อมูลพื้นฐานต้องครบ ส่วน fingerprint_id ยังเว้นว่างได้
    if not student_id or not full_name:
        return jsonify({
            "success": False,
            "message": "กรุณากรอกรหัสนักศึกษาและชื่อ-นามสกุล"
        }), 400

    if fingerprint_id is not None and not fingerprint_id.isdigit():
        return jsonify({
            "success": False,
            "message": "รหัสลายนิ้วมือต้องเป็นตัวเลข"
        }), 400

    if email and not re.match(
        r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$",
        email
    ):
        return jsonify({
            "success": False,
            "message": "รูปแบบ Email ไม่ถูกต้อง"
        }), 400

    try:
        # Check duplicate student ID
        existing_student = (
            supabase.table("users")
            .select("id")
            .eq("student_id", student_id)
            .limit(1)
            .execute()
        )

        if existing_student.data:
            return jsonify({
                "success": False,
                "message": "รหัสนักศึกษานี้มีอยู่ในระบบแล้ว"
            }), 409

        # Check duplicate fingerprint ID in both primary and backup columns
        if fingerprint_id:
            for column in ("fingerprint_id", "fingerprint_id_backup"):
                existing_fingerprint = (
                    supabase.table("users")
                    .select("id")
                    .eq(column, fingerprint_id)
                    .limit(1)
                    .execute()
                )

                if existing_fingerprint.data:
                    return jsonify({
                        "success": False,
                        "message": "รหัสลายนิ้วมือนี้มีผู้ใช้งานแล้ว"
                    }), 409

        # Validate Group (กลุ่มเรียนของผู้ใช้งาน)
        group_id = None

        if group_id_raw not in (None, ""):
            try:
                group_id = int(group_id_raw)
            except (ValueError, TypeError):
                return jsonify({
                    "success": False,
                    "message": "กลุ่มเรียนไม่ถูกต้อง"
                }), 400

            group_response = (
                supabase.table("groups")
                .select("id")
                .eq("id", group_id)
                .limit(1)
                .execute()
            )

            if not group_response.data:
                return jsonify({
                    "success": False,
                    "message": "ไม่พบกลุ่มเรียนที่เลือก"
                }), 404

        # Thailand timestamp
        created_at = datetime.now(
            timezone(timedelta(hours=7))
        ).isoformat(timespec="seconds")

        user_data = {
            "student_no": student_no,
            "student_id": student_id,
            "prefix": prefix or None,
            "first_name": first_name or None,
            "last_name": last_name or None,
            "full_name": full_name,
            "email": email,
            "department": department or None,
            "fingerprint_id": fingerprint_id,
            "created_at": created_at
        }

        if group_id is not None:
            user_data["group_id"] = group_id

        # Insert user
        response = (
            supabase.table("users")
            .insert(user_data)
            .execute()
        )

        if not response.data:
            raise Exception("User insert returned no data")

        user = response.data[0]

        # Return only public fields
        return jsonify({
            "success": True,
            "message": "เพิ่มผู้ใช้สำเร็จ",
            "user": {
                "id": user.get("id"),
                "student_id": user.get("student_id"),
                "full_name": user.get("full_name"),
                "email": user.get("email"),
                "department": user.get("department"),
                "fingerprint_id": user.get("fingerprint_id"),
                "fingerprint_id_backup": user.get("fingerprint_id_backup"),
                "group_id": user.get("group_id"),
                "created_at": user.get("created_at")
            }
        }), 201

    except Exception:
        current_app.logger.exception("Unable to create user")

        return jsonify({
            "success": False,
            "message": "ไม่สามารถเพิ่มผู้ใช้ได้"
        }), 500

@users_bp.route("/api/users/<int:user_id>", methods=["DELETE"])
@admin_required
def delete_user(user_id):
    try:
        existing = (
            supabase.table("users")
            .select("id")
            .eq("id", user_id)
            .limit(1)
            .execute()
        )
        if not existing.data:
            return jsonify({"success": False, "message": "ไม่พบผู้ใช้ที่ต้องการลบ"}), 404

        # เก็บประวัติการเช็กชื่อไว้เสมอ ไม่อนุญาตลบผู้ใช้ที่มีประวัติ
        logs = (
            supabase.table("scan_logs")
            .select("id")
            .eq("user_id", user_id)
            .limit(1)
            .execute()
        )
        if logs.data:
            return jsonify({
                "success": False,
                "message": "ไม่สามารถลบผู้ใช้นี้ได้ เนื่องจากมีประวัติการเช็กชื่อ"
            }), 409

        response = (
            supabase.table("users")
            .delete()
            .eq("id", user_id)
            .execute()
        )
        if not response.data:
            return jsonify({"success": False, "message": "ไม่สามารถลบผู้ใช้ได้"}), 400

        return jsonify({"success": True, "message": "ลบผู้ใช้สำเร็จ"}), 200
    except Exception:
        current_app.logger.exception("Unable to delete user")
        return jsonify({"success": False, "message": "ไม่สามารถลบผู้ใช้ได้"}), 500


@users_bp.route("/api/sections", methods=["POST"])
@admin_required
def create_section():
    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name") or "").strip()

    if not name:
        return jsonify({
            "success": False,
            "message": "กรุณากรอกชื่อ Section"
        }), 400

    try:
        # ตรวจสอบชื่อ Section ซ้ำ
        existing = (
            supabase.table("sections")
            .select("id")
            .ilike("name", name)
            .limit(1)
            .execute()
        )

        if existing.data:
            return jsonify({
                "success": False,
                "message": "ชื่อ Section นี้มีอยู่ในระบบแล้ว"
            }), 409

        response = (
            supabase.table("sections")
            .insert({"name": name})
            .execute()
        )

        if not response.data:
            raise Exception("Section insert returned no data")

        return jsonify({
            "success": True,
            "message": "เพิ่ม Section สำเร็จ",
            "section": response.data[0]
        }), 201

    except Exception:
        current_app.logger.exception("Unable to create section")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถเพิ่ม Section ได้"
        }), 500


@users_bp.route("/api/sections/<int:section_id>", methods=["DELETE"])
@admin_required
def delete_section(section_id):
    try:
        # ตรวจสอบว่ามีผู้ใช้งานอยู่ใน Section นี้หรือไม่
        users = (
            supabase.table("users")
            .select("id")
            .eq("section_id", section_id)
            .limit(1)
            .execute()
        )

        if users.data:
            return jsonify({
                "success": False,
                "message": "ไม่สามารถลบ Section ได้ เนื่องจากมีผู้ใช้งานอยู่"
            }), 409

        subjects = (
            supabase.table("subjects")
            .select("id")
            .eq("section_id", section_id)
            .limit(1)
            .execute()
        )
        if subjects.data:
            return jsonify({
                "success": False,
                "message": "ไม่สามารถลบ Section ได้ เนื่องจากมีรายวิชาใช้งานอยู่"
            }), 409

        response = (
            supabase.table("sections")
            .delete()
            .eq("id", section_id)
            .execute()
        )

        if not response.data:
            return jsonify({
                "success": False,
                "message": "ไม่พบ Section ที่ต้องการลบ"
            }), 404

        return jsonify({
            "success": True,
            "message": "ลบ Section สำเร็จ"
        }), 200

    except Exception:
        current_app.logger.exception("Unable to delete section")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถลบ Section ได้"
        }), 500


@users_bp.route("/api/users/import", methods=["POST"])
@admin_required
def import_users_excel():
    file = request.files.get("excel_file")

    if not file or not file.filename:
        return jsonify({
            "success": False,
            "message": "กรุณาเลือกไฟล์ Excel"
        }), 400

    if not file.filename.lower().endswith((".xlsx", ".xlsm")):
        return jsonify({
            "success": False,
            "message": "รองรับเฉพาะไฟล์ .xlsx และ .xlsm"
        }), 400

    workbook = None

    try:
        workbook = load_workbook(
            file,
            read_only=True,
            data_only=True
        )

        sheet = workbook.active

        header_values = next(
            sheet.iter_rows(min_row=1, max_row=1, values_only=True),
            None
        )

        if not header_values:
            raise ValueError("ไฟล์ Excel ไม่มีหัวคอลัมน์")

        # รองรับ Header ภาษาไทยและภาษาอังกฤษ
        aliases = {
            "เลขที่": "student_no",
            "student_no": "student_no",

            "เลขนศ": "student_id",
            "เลขนักศึกษา": "student_id",
            "student_id": "student_id",

            "คำนำหน้า": "prefix",
            "prefix": "prefix",

            "ชื่อ": "first_name",
            "first_name": "first_name",

            "นามสกุล": "last_name",
            "last_name": "last_name",

            "ชื่อ-นามสกุล": "full_name",
            "full_name": "full_name",

            "สาขา": "department",
            "department": "department",

            "กลุ่มเรียน": "group",
            "group": "group",
            "group_id": "group_id",
            "section": "group",
            "section_id": "group_id",

            "email": "email"
        }

        headers = [
            aliases.get(str(value or "").strip().lower(),
                        str(value or "").strip().lower())
            for value in header_values
        ]

        required = ["student_id"]

        missing = [
            column for column in required
            if column not in headers
        ]

        if missing:
            raise ValueError(
                "ไม่พบคอลัมน์: " + ", ".join(missing)
            )

        # ตรวจสอบว่ามีคอลัมน์ชื่อครบหรือไม่
        if "full_name" not in headers:
            if not all(
                field in headers
                for field in ["prefix", "first_name", "last_name"]
            ):
                raise ValueError(
                    "ต้องมีคอลัมน์ คำนำหน้า ชื่อ และนามสกุล"
                )

        group_response = (
            supabase.table("groups")
            .select("id, name")
            .execute()
        )

        group_map = {
            str(item["name"]).strip().casefold(): int(item["id"])
            for item in (group_response.data or [])
            if item.get("name") and item.get("id") is not None
        }

        valid_group_ids = {
            str(item["id"])
            for item in (group_response.data or [])
        }

        result = {
            "inserted": 0,
            "updated": 0,
            "skipped": 0,
            "errors": []
        }

        seen_student_ids = set()

        for row_number, values in enumerate(
            sheet.iter_rows(min_row=2, values_only=True),
            start=2
        ):
            if not any(value is not None for value in values):
                continue

            row = dict(zip(headers, values))

            try:
                # Student Number
                raw_student_no = row.get("student_no")
                student_no = None

                if raw_student_no not in (None, ""):
                    student_no = int(float(raw_student_no))

                    if student_no < 1:
                        raise ValueError("เลขที่ต้องมากกว่า 0")

                # Student ID
                student_id = str(
                    row.get("student_id") or ""
                ).strip()

                if student_id.endswith(".0"):
                    student_id = student_id[:-2]

                if not student_id:
                    raise ValueError("กรุณาระบุรหัสนักศึกษา")

                if student_id in seen_student_ids:
                    raise ValueError(
                        f"รหัสนักศึกษา {student_id} ซ้ำในไฟล์"
                    )

                seen_student_ids.add(student_id)

                # Name
                prefix = str(row.get("prefix") or "").strip()
                first_name = str(
                    row.get("first_name") or ""
                ).strip()
                last_name = str(
                    row.get("last_name") or ""
                ).strip()

                full_name = str(
                    row.get("full_name") or ""
                ).strip()

                if not full_name:
                    if not first_name or not last_name:
                        raise ValueError(
                            "กรุณาระบุชื่อและนามสกุล"
                        )

                    full_name = " ".join(
                        part for part in [
                            prefix,
                            first_name,
                            last_name
                        ] if part
                    )

                # Department
                department = str(
                    row.get("department") or ""
                ).strip() or None

                email = str(
                    row.get("email") or ""
                ).strip().lower() or None

                if email and not re.match(
                    r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$",
                    email
                ):
                    raise ValueError("รูปแบบ Email ไม่ถูกต้อง")

                # Resolve Group (กลุ่มเรียนของผู้ใช้งาน)
                group_id = None

                raw_group_id = row.get("group_id")
                raw_group_name = str(row.get("group") or "").strip()

                if raw_group_id not in (None, ""):
                    group_text = str(raw_group_id).strip()

                    if group_text.endswith(".0"):
                        group_text = group_text[:-2]

                    if group_text not in valid_group_ids:
                        raise ValueError(
                            f"ไม่พบ Group ID: {group_text}"
                        )

                    group_id = int(group_text)

                elif raw_group_name:
                    matched_id = group_map.get(raw_group_name.casefold())

                    if matched_id is None:
                        raise ValueError(
                            f"ไม่พบกลุ่มเรียน: {raw_group_name}"
                        )

                    group_id = matched_id

                # Prepare user data
                user_data = {
                    "student_no": student_no,
                    "student_id": student_id,
                    "prefix": prefix or None,
                    "first_name": first_name or None,
                    "last_name": last_name or None,
                    "full_name": full_name,
                    "department": department,
                    "email": email
                }

                if group_id is not None:
                    user_data["group_id"] = group_id

                # Check existing student
                existing = (
                    supabase.table("users")
                    .select("id")
                    .eq("student_id", student_id)
                    .limit(1)
                    .execute()
                )

                if existing.data:
                    # ไม่แก้ไข fingerprint_id และ fingerprint_template
                    supabase.table("users").update(
                        user_data
                    ).eq(
                        "id", existing.data[0]["id"]
                    ).execute()

                    result["updated"] += 1

                else:
                    from datetime import datetime, timezone, timedelta

                    user_data["created_at"] = datetime.now(
                        timezone(timedelta(hours=7))
                    ).isoformat(timespec="seconds")

                    supabase.table("users").insert(
                        user_data
                    ).execute()

                    result["inserted"] += 1

            except Exception as exc:
                result["skipped"] += 1
                result["errors"].append({
                    "row": row_number,
                    "student_id": str(
                        row.get("student_id") or ""
                    ),
                    "message": str(exc)
                })

        return jsonify({
            "success": True,
            "message": "Import ผู้ใช้เสร็จสิ้น",
            "result": result
        }), 200

    except ValueError as exc:
        return jsonify({
            "success": False,
            "message": str(exc)
        }), 400

    except Exception:
        current_app.logger.exception("Unable to import users")

        return jsonify({
            "success": False,
            "message": "ไม่สามารถ Import ผู้ใช้ได้"
        }), 500

    finally:
        if workbook is not None:
            workbook.close()


# Save fingerprint template from the local Scanner Agent only.
@users_bp.route("/api/users/<int:user_id>/fingerprint", methods=["PUT"])
def save_user_fingerprint(user_id):
    expected = os.getenv("SCANNER_AGENT_TOKEN", "")
    supplied = request.headers.get("X-Scanner-Agent-Token", "")
    if not expected or not supplied or not secrets.compare_digest(expected, supplied):
        return jsonify({
            "success": False,
            "message": "Scanner Agent authentication failed"
        }), 401

    payload = request.get_json(silent=True) or {}
    template_base64 = str(payload.get("template") or "").strip()

    fingerprint_type = str(
        payload.get("fingerprint_type") or "primary"
    ).strip().lower()

    if fingerprint_type not in ("primary", "backup"):
        return jsonify({
            "success": False,
            "message": "fingerprint_type ต้องเป็น primary หรือ backup"
        }), 400

    if not template_base64 or len(template_base64) > 20000:
        return jsonify({"success": False, "message": "Fingerprint Template ไม่ถูกต้อง"}), 400

    try:
        template_bytes = base64.b64decode(template_base64, validate=True)
    except (binascii.Error, ValueError):
        return jsonify({"success": False, "message": "Fingerprint Template ต้องเป็น Base64 ที่ถูกต้อง"}), 400

    if not 512 <= len(template_bytes) <= 4096:
        return jsonify({"success": False, "message": "ขนาด Fingerprint Template ไม่ถูกต้อง"}), 400

    try:
        existing = (
            supabase.table("users")
            .select("id, fingerprint_id, fingerprint_id_backup")
            .eq("id", user_id)
            .limit(1)
            .execute()
        )
        if not existing.data:
            return jsonify({"success": False, "message": "ไม่พบนักศึกษาที่ต้องการลงทะเบียน"}), 404

        if user_id < 1 or user_id > 2147483647:
            return jsonify({
                "success": False,
                "message": "User ID อยู่นอกขอบเขตที่ Scanner SDK รองรับ"
            }), 400

        if fingerprint_type == "primary":
            fingerprint_id = str(user_id)
            id_column = "fingerprint_id"
            other_id_column = "fingerprint_id_backup"
            template_column = "fingerprint_template"
        else:
            backup_id = 1000000000 + user_id

            if backup_id > 2147483647:
                return jsonify({
                    "success": False,
                    "message": "Backup Fingerprint ID เกินขอบเขตที่ Scanner SDK รองรับ"
                }), 400

            fingerprint_id = str(backup_id)
            id_column = "fingerprint_id_backup"
            other_id_column = "fingerprint_id"
            template_column = "fingerprint_template_backup"

        # Prevent collisions with another user's primary/backup ID,
        # and prevent a user's primary and backup IDs from being identical.
        for column in ("fingerprint_id", "fingerprint_id_backup"):
            duplicate = (
                supabase.table("users")
                .select("id")
                .eq(column, fingerprint_id)
                .limit(1)
                .execute()
            )

            if duplicate.data:
                duplicate_user_id = duplicate.data[0]["id"]

                if duplicate_user_id != user_id or column == other_id_column:
                    return jsonify({
                        "success": False,
                        "message": "Fingerprint ID นี้ถูกใช้งานแล้ว"
                    }), 409

        updated = (
            supabase.table("users")
            .update({
                id_column: fingerprint_id,
                template_column: template_base64
            })
            .eq("id", user_id)
            .execute()
        )
        if not updated.data:
            raise RuntimeError("Fingerprint update returned no data")

        return jsonify({
            "success": True,
            "message": (
                "ลงทะเบียนลายนิ้วมือสำเร็จ"
                if fingerprint_type == "primary"
                else "ลงทะเบียนลายนิ้วมือสำรองสำเร็จ"
            ),
            "user_id": user_id,
            "fingerprint_id": fingerprint_id,
            "fingerprint_type": fingerprint_type
        }), 200

    except Exception:
        current_app.logger.exception("Unable to save fingerprint for user %s", user_id)
        return jsonify({"success": False, "message": "ไม่สามารถบันทึก Fingerprint Template ได้"}), 500
