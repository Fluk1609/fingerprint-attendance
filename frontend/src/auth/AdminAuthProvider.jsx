import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { API_BASE_URL, cancelAdminLogin, getAdminSession, setAdminSession } from "../services/admin-auth.service.js";

const AdminAuthContext = createContext(null);
export const useAdminAuth = () => useContext(AdminAuthContext);

export default function AdminAuthProvider({ children }) {
  const [admin, setAdmin] = useState(getAdminSession());
  const [checking, setChecking] = useState(true);
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/auth/me`, { credentials: "include", cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      const value = res.ok ? data.admin : null;
      setAdmin(value); setAdminSession(value);
    } catch { setAdmin(null); setAdminSession(null); }
    finally { setChecking(false); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const openLogin = () => { setError(""); setOpen(true); };
    window.addEventListener("admin:login-required", openLogin);
    return () => window.removeEventListener("admin:login-required", openLogin);
  }, []);

  const login = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/auth/login`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "เข้าสู่ระบบไม่สำเร็จ");
      setAdmin(data.admin); setAdminSession(data.admin); setPassword(""); setOpen(false);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const logout = async () => {
    try { await fetch(`${API_BASE_URL}/api/admin/auth/logout`, { method: "POST", credentials: "include" }); }
    finally { setAdmin(null); setAdminSession(null); }
  };

  return <AdminAuthContext.Provider value={{ admin, checking, login, logout, openLogin: () => setOpen(true) }}>
    {children}
    {open && <div className="admin-login-overlay" role="presentation">
      <form className="admin-login-modal" onSubmit={login}>
        <h2>Admin Login</h2><p>กรุณาเข้าสู่ระบบเพื่อดำเนินการแก้ไขข้อมูล</p>
        {error && <div className="admin-login-error" role="alert">{error}</div>}
        <label>Username<input autoFocus autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} required /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></label>
        <div className="admin-login-actions">
          <button type="button" className="btn-secondary" onClick={() => { setOpen(false); cancelAdminLogin(); }} disabled={busy}>ยกเลิก</button>
          <button type="submit" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ..." : "เข้าสู่ระบบ"}</button>
        </div>
      </form>
    </div>}
  </AdminAuthContext.Provider>;
}
