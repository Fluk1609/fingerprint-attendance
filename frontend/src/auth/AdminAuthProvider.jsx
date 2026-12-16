import { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  API_BASE_URL,
  cancelAdminLogin,
  getAdminSession,
  setAdminSession
} from "../services/admin-auth.service.js";

const AdminAuthContext = createContext(null);
export const useAdminAuth = () => useContext(AdminAuthContext);

export default function AdminAuthProvider({ children }) {
  const [admin, setAdmin] = useState(getAdminSession());
  const [teacher, setTeacher] = useState(null);
  const [role, setRole] = useState("admin");
  const [checking, setChecking] = useState(true);
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showTeacherForm, setShowTeacherForm] = useState(false);
  const [teacherFullName, setTeacherFullName] = useState("");
  const [teacherUsername, setTeacherUsername] = useState("");
  const [teacherPassword, setTeacherPassword] = useState("");
  const [teacherFormMessage, setTeacherFormMessage] = useState("");
  

  const refresh = useCallback(async () => {
    try {
      const [adminRes, teacherRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/admin/auth/me`, {
          credentials: "include", cache: "no-store"
        }),
        fetch(`${API_BASE_URL}/api/teacher/auth/me`, {
          credentials: "include", cache: "no-store"
        })
      ]);

      const [adminData, teacherData] = await Promise.all([
        adminRes.json().catch(() => ({})),
        teacherRes.json().catch(() => ({}))
      ]);

      const currentAdmin = adminRes.ok ? adminData.admin || null : null;
      const currentTeacher = teacherRes.ok ? teacherData.teacher || null : null;

      setAdmin(currentAdmin);
      setTeacher(currentAdmin ? null : currentTeacher);
      setAdminSession(currentAdmin);
      if (currentAdmin) setRole("admin");
      else if (currentTeacher) setRole("teacher");
    } catch {
      setAdmin(null);
      setTeacher(null);
      setAdminSession(null);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    const openLogin = () => {
      setRole("admin");
      setError("");
      setPassword("");
      setOpen(true);
    };
    window.addEventListener("admin:login-required", openLogin);
    return () => window.removeEventListener("admin:login-required", openLogin);
  }, []);

  const login = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");

    const isAdmin = role === "admin";
    const endpoint = isAdmin
      ? "/api/admin/auth/login"
      : "/api/teacher/auth/login";
    const logoutEndpoint = isAdmin
      ? "/api/teacher/auth/logout"
      : "/api/admin/auth/logout";

    try {
      // Keep only one role session active in this browser.
      await fetch(`${API_BASE_URL}${logoutEndpoint}`, {
        method: "POST",
        credentials: "include"
      }).catch(() => {});

      const res = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.message || "เข้าสู่ระบบไม่สำเร็จ");
      }

      if (isAdmin) {
        setAdmin(data.admin || null);
        setTeacher(null);
        setAdminSession(data.admin || null);
      } else {
        setTeacher(data.teacher || null);
        setAdmin(null);
        setAdminSession(null);
      }

      setPassword("");
      setOpen(false);
    } catch (err) {
      setError(err.message || "เข้าสู่ระบบไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    const isAdmin = role === "admin";
    const endpoint = isAdmin
      ? "/api/admin/auth/logout"
      : "/api/teacher/auth/logout";

    try {
      await fetch(`${API_BASE_URL}${endpoint}`, {
        method: "POST",
        credentials: "include"
      });
    } finally {
      setAdmin(null);
      setTeacher(null);
      setAdminSession(null);
    }
  };

  const openLogin = () => {
    setRole("admin");
    setUsername("");
    setPassword("");
    setError("");
    setOpen(true);
  };

  const closeLogin = () => {
    setOpen(false);
    setPassword("");
    setTeacherPassword("");
    setShowTeacherForm(false);
    setTeacherFormMessage("");
    cancelAdminLogin();
  };

  const openAddTeacher = () => {
    setError("");
    setTeacherFormMessage("");
    if (!admin) {
      setRole("admin");
      setError("การเพิ่มบัญชีอาจารย์ต้องเข้าสู่ระบบ Admin ก่อน กรุณา Login Admin แล้วเปิดหน้าต่างนี้อีกครั้ง");
      return;
    }
    setShowTeacherForm(true);
  };

  const createTeacher = async (event) => {
    event.preventDefault();
    setBusy(true);
    setTeacherFormMessage("");
    try {
      const res = await fetch(`${API_BASE_URL}/api/teacher/auth/register`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: teacherFullName,
          username: teacherUsername,
          password: teacherPassword
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "เพิ่มบัญชีอาจารย์ไม่สำเร็จ");
      setTeacherFormMessage("เพิ่มบัญชีอาจารย์เรียบร้อยแล้ว สามารถใช้ Username และ Password เข้าสู่ระบบได้");
      setTeacherFullName("");
      setTeacherUsername("");
      setTeacherPassword("");
    } catch (err) {
      setTeacherFormMessage(err.message || "เพิ่มบัญชีอาจารย์ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  const isAuthenticated = Boolean(admin || teacher);
  const currentRole = admin ? "admin" : teacher ? "teacher" : role;

  return (
    <AdminAuthContext.Provider value={{
      admin,
      teacher,
      role: currentRole,
      currentUser: admin || teacher,
      isAuthenticated,
      checking,
      login,
      logout,
      openLogin
    }}>
      {children}
      {open && (
        <div className="admin-login-overlay" role="presentation">
          <form className="admin-login-modal" onSubmit={showTeacherForm ? createTeacher : login}>
            <h2>เข้าสู่ระบบ</h2>
            <p>เลือกประเภทผู้ใช้งานเพื่อเข้าสู่ระบบ</p>

            <div className="login-role-selector">
              <button
                type="button"
                className={role === "admin" ? "active" : ""}
                onClick={() => { setRole("admin"); setError(""); }}
                disabled={busy}
              >
                Admin
              </button>
              <button
                type="button"
                className={role === "teacher" ? "active" : ""}
                onClick={() => { setRole("teacher"); setError(""); }}
                disabled={busy}
              >
                Teacher
              </button>
            </div>

            {role === "teacher" && !showTeacherForm && (
              <button type="button" className="teacher-add-button" onClick={openAddTeacher} disabled={busy}>
                + เพิ่มอาจารย์
              </button>
            )}

            {showTeacherForm ? (
              <div className="teacher-create-form">
                <h3>เพิ่มบัญชีอาจารย์</h3>
                <label>ชื่อ-นามสกุล
                  <input value={teacherFullName} onChange={e => setTeacherFullName(e.target.value)} required disabled={busy} />
                </label>
                <label>Username
                  <input autoComplete="off" value={teacherUsername} onChange={e => setTeacherUsername(e.target.value)} required disabled={busy} />
                </label>
                <label>Password
                  <input type="password" autoComplete="new-password" minLength={8} value={teacherPassword} onChange={e => setTeacherPassword(e.target.value)} required disabled={busy} />
                </label>
                {teacherFormMessage && <div className="teacher-form-message" role="status">{teacherFormMessage}</div>}
                <div className="admin-login-actions">
                  <button type="button" className="btn-secondary" onClick={() => { setShowTeacherForm(false); setTeacherFormMessage(""); }} disabled={busy}>ย้อนกลับ</button>
                  <button type="submit" disabled={busy}>{busy ? "กำลังบันทึก..." : "บันทึกอาจารย์"}</button>
                </div>
              </div>
            ) : <>
            <p className="login-role-description">
              {role === "admin"
                ? "เข้าสู่ระบบผู้ดูแลระบบ"
                : "เข้าสู่ระบบสำหรับครูผู้สอน"}
            </p>

            {error && <div className="admin-login-error" role="alert">{error}</div>}

            <label>
              Username
              <input
                autoFocus
                autoComplete="username"
                value={username}
                onChange={e => setUsername(e.target.value)}
                required
                disabled={busy}
              />
            </label>

            <label>
              Password
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                disabled={busy}
              />
            </label>

            <div className="admin-login-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={closeLogin}
                disabled={busy}
              >
                ยกเลิก
              </button>
              <button type="submit" disabled={busy}>
                {busy ? "กำลังเข้าสู่ระบบ..." : "เข้าสู่ระบบ"}
              </button>
            </div>
            </>}
          </form>
        </div>
      )}
    </AdminAuthContext.Provider>
  );
}
