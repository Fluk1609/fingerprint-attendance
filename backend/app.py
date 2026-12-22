import os
import requests
from dotenv import load_dotenv
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired
load_dotenv()
from flask import Flask, jsonify, request, make_response
from flask_cors import CORS
from config.database import supabase
from routes.checkin import checkin_bp
from routes.users import users_bp
from routes.subjects import subjects_bp
from routes.subject_students import subject_students_bp
from routes.semesters import semesters_bp
from routes.reports import reports_bp
from routes.admin_auth import admin_auth_bp
from routes.teacher_auth import teacher_auth_bp
from services.admin_auth import get_current_admin
from services.teacher_auth import get_current_teacher
app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY")

CORS(
    app,
    resources={
        r"/api/*": {
            "origins": [
                "https://fingerprint-attendance.app",
                "https://fingerprint-attendances.vercel.app",
                "https://fingerprint-attendance-seven.vercel.app",
                "http://localhost:5173",
                "http://127.0.0.1:5173",
            ]
        }
    },
    supports_credentials=True
)
SCANNER_AGENT_URL = os.getenv("SCANNER_AGENT_URL", "").rstrip("/")
SCANNER_PROXY_TOKEN = os.getenv("SCANNER_PROXY_TOKEN", "")
app.register_blueprint(checkin_bp)
app.register_blueprint(users_bp)
app.register_blueprint(subjects_bp)
app.register_blueprint(subject_students_bp)
app.register_blueprint(semesters_bp)
app.register_blueprint(reports_bp)
app.register_blueprint(admin_auth_bp)
app.register_blueprint(teacher_auth_bp)


@app.route("/api/scanner/auth-token", methods=["POST"])
def scanner_auth_token():
    secret = app.secret_key
    if not secret:
        return jsonify({
            "success": False,
            "message": "FLASK_SECRET_KEY is not configured"
        }), 503

    try:
        admin = get_current_admin()
        teacher = None if admin else get_current_teacher()

        if not admin and not teacher:
            response = jsonify({
                "success": False,
                "code": "AUTH_REQUIRED",
                "message": "กรุณาเข้าสู่ระบบ Admin หรือ Teacher ก่อนลงทะเบียนลายนิ้วมือ"
            })
            response.headers["Cache-Control"] = "no-store"
            return response, 401

        current_user = admin or teacher
        role = "admin" if admin else "teacher"
        serializer = URLSafeTimedSerializer(
            secret,
            salt="fingerprint-scanner-enrollment-v1"
        )
        token = serializer.dumps({
            "sub": str(current_user["id"]),
            "role": role
        })

        response = jsonify({
            "success": True,
            "token": token,
            "expires_in": 300,
            "role": role
        })
        response.headers["Cache-Control"] = "no-store"
        return response, 200

    except Exception:
        app.logger.exception("Scanner enrollment token issuance failed")
        return jsonify({
            "success": False,
            "message": "ไม่สามารถออก Scanner Enrollment Token ได้"
        }), 500

@app.route("/api/health", methods=["GET"])
def health_check():
    return jsonify({
        "success": True,
        "message": "Fingerprint Attendance API is running"
    }), 200

@app.route("/api/health/database", methods=["GET"])
def database_health():
    try:
        response = supabase.table("users").select("id").limit(1).execute()

        return jsonify({
            "success": True,
            "message": "Supabase connection successful"
        }), 200

    except Exception as e:
        app.logger.exception("Supabase connection failed")

        return jsonify({
            "success": False,
            "message": "Unable to connect to database"
        }), 500

@app.route("/api/scanner/<path:path>", methods=["GET", "POST", "PUT", "DELETE"])
def scanner_proxy(path):
    if not SCANNER_AGENT_URL:
        return jsonify({
            "success": False,
            "message": "Scanner Agent URL is not configured"
        }), 503

    if not SCANNER_PROXY_TOKEN:
        return jsonify({
            "success": False,
            "message": "Scanner authentication is not configured"
        }), 503

    url = f"{SCANNER_AGENT_URL}/api/scanner/{path}"

    headers = {
        "X-Scanner-Proxy-Token": SCANNER_PROXY_TOKEN
    }

    try:
        response = requests.request(
            method=request.method,
            url=url,
            params=request.args,
            json=request.get_json(silent=True),
            headers=headers,
            timeout=120
        )

        content_type = response.headers.get("Content-Type", "")

        if "application/json" not in content_type.lower():
            app.logger.error(
                "Scanner Agent returned unexpected content type: %s",
                content_type
            )

            return jsonify({
                "success": False,
                "message": "Scanner Agent returned an invalid response"
            }), 502

        return make_response(
            response.content,
            response.status_code,
            {"Content-Type": content_type}
        )

    except requests.Timeout:
        app.logger.exception("Scanner Agent request timed out")

        return jsonify({
            "success": False,
            "message": "Scanner Agent request timed out"
        }), 504

    except requests.RequestException:
        app.logger.exception("Unable to connect to Scanner Agent")

        return jsonify({
            "success": False,
            "message": "Unable to connect to Scanner Agent"
        }), 502


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True
    )