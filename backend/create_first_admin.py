import re
from getpass import getpass

from config.database import supabase
from services.admin_auth import create_password_hash


def main():
    # Bootstrap is intentionally allowed only while no Admin account exists.
    existing = (
        supabase.table("admin_users")
        .select("id")
        .limit(1)
        .execute()
    )

    if existing.data:
        print("มีบัญชี Admin อยู่แล้ว ยกเลิกการสร้าง Admin คนแรก")
        return

    username = input("Username (4-40 ตัว a-z, 0-9, . _ -): ").strip().lower()
    if not re.fullmatch(r"[a-z0-9._-]{4,40}", username):
        print("Username ไม่ถูกต้อง")
        return

    full_name = input("ชื่อ Admin: ").strip()
    if not full_name:
        print("กรุณาระบุชื่อ Admin")
        return

    password = getpass("Password (อย่างน้อย 12 ตัวอักษร): ")
    confirm = getpass("Confirm Password: ")

    if len(password) < 12:
        print("Password ต้องมีอย่างน้อย 12 ตัวอักษร")
        return

    if password != confirm:
        print("Password ไม่ตรงกัน")
        return

    # Re-check immediately before insert to reduce accidental duplicate bootstrap.
    existing = (
        supabase.table("admin_users")
        .select("id")
        .limit(1)
        .execute()
    )
    if existing.data:
        print("มีบัญชี Admin อยู่แล้ว ยกเลิก")
        return

    result = supabase.table("admin_users").insert({
        "username": username,
        "password_hash": create_password_hash(password),
        "full_name": full_name,
        "is_active": True
    }).execute()

    if not result.data:
        print("ไม่สามารถสร้าง Admin ได้")
        return

    print(f"สร้าง Admin สำเร็จ: {username}")


if __name__ == "__main__":
    main()
