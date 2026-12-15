import { useCallback, useEffect, useMemo, useState } from "react";
import { useAdminAuth } from "../auth/AdminAuthProvider";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

export default function Teachers() {
  const { admin, checking, openLogin } = useAdminAuth();
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState("all");
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ full_name: "", username: "", password: "" });
  const [saving, setSaving] = useState(false);
  const [confirmTeacher, setConfirmTeacher] = useState(null);

  const loadTeachers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API_BASE_URL}/api/admin/teachers`, {
        credentials: "include", cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "โหลดรายชื่ออาจารย์ไม่สำเร็จ");
      setTeachers(data.teachers || []);
    } catch (err) {
      setError(err.message || "เกิดข้อผิดพลาด");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (admin) loadTeachers();
    else setLoading(false);
  }, [admin, loadTeachers]);

  const filteredTeachers = useMemo(() => teachers.filter((teacher) => {
    const q = keyword.trim().toLowerCase();
    const matchesText = !q || [teacher.full_name, teacher.username].some(value => String(value || "").toLowerCase().includes(q));
    const matchesStatus = status === "all" || (status === "active" ? teacher.is_active : !teacher.is_active);
    return matchesText && matchesStatus;
  }), [teachers, keyword, status]);

  const openCreate = () => {
    setEditing("new");
    setForm({ full_name: "", username: "", password: "" });
    setError(""); setMessage("");
  };

  const openEdit = (teacher) => {
    setEditing(teacher);
    setForm({ full_name: teacher.full_name || "", username: teacher.username || "", password: "" });
    setError(""); setMessage("");
  };

  const saveTeacher = async (event) => {
    event.preventDefault();
    setSaving(true); setError(""); setMessage("");
    const isNew = editing === "new";
    try {
      const response = await fetch(isNew ? `${API_BASE_URL}/api/admin/teachers` : `${API_BASE_URL}/api/admin/teachers/${editing.id}`, {
        method: isNew ? "POST" : "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "บันทึกข้อมูลไม่สำเร็จ");
      setMessage(data.message || "บันทึกข้อมูลเรียบร้อยแล้ว");
      setEditing(null);
      await loadTeachers();
    } catch (err) {
      setError(err.message || "เกิดข้อผิดพลาด");
    } finally { setSaving(false); }
  };

  const toggleStatus = async () => {
    if (!confirmTeacher) return;

    const teacher = confirmTeacher;
    const nextStatus = !teacher.is_active;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API_BASE_URL}/api/admin/teachers/${teacher.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: nextStatus })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || "เปลี่ยนสถานะไม่สำเร็จ");
      }

      setMessage(data.message || "เปลี่ยนสถานะเรียบร้อยแล้ว");
      setConfirmTeacher(null);
      await loadTeachers();
    } catch (err) {
      setError(err.message || "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  };

  if (checking) return <section className="card teachers-page"><p>กำลังตรวจสอบสิทธิ์...</p></section>;
  if (!admin) return <section className="card teachers-page"><h2>จัดการอาจารย์</h2><p>เมนูนี้สำหรับ Admin เท่านั้น</p><button onClick={openLogin}>เข้าสู่ระบบ Admin</button></section>;

  return (
    <section className="card teachers-page">
      <div className="teachers-heading">
        <div><h1>จัดการอาจารย์</h1><p>เพิ่ม แก้ไข และจัดการสถานะบัญชีอาจารย์</p></div>
        <button type="button" onClick={openCreate}>+ เพิ่มอาจารย์</button>
      </div>

      {message && <div className="teachers-alert success" role="status">{message}</div>}
      {error && <div className="teachers-alert error" role="alert">{error}</div>}

      <div className="teachers-filters">
        <input value={keyword} onChange={e => setKeyword(e.target.value)} placeholder="ค้นหาชื่อหรือ Username" />
        <select value={status} onChange={e => setStatus(e.target.value)}>
          <option value="all">ทุกสถานะ</option><option value="active">ใช้งาน</option><option value="inactive">ระงับ</option>
        </select>
        <button type="button" className="btn-secondary" onClick={loadTeachers}>รีเฟรช</button>
      </div>

      {loading ? <p>กำลังโหลดข้อมูล...</p> : (
        <div className="teachers-table-wrap">
          <table className="teachers-table">
            <thead><tr><th>ที่</th><th>ชื่อ-นามสกุล</th><th>Username</th><th>สถานะ</th><th>จัดการ</th></tr></thead>
            <tbody>
              {filteredTeachers.length ? filteredTeachers.map((teacher, index) => (
                <tr key={teacher.id}>
                  <td>{index + 1}</td><td>{teacher.full_name}</td><td>{teacher.username}</td>
                  <td><span className={`teacher-status ${teacher.is_active ? "active" : "inactive"}`}>{teacher.is_active ? "ใช้งาน" : "ระงับ"}</span></td>
                  <td className="teacher-actions"><button type="button" className="btn-secondary" onClick={() => openEdit(teacher)}>แก้ไข</button><button type="button" className={teacher.is_active ? "btn-danger" : "btn-secondary"} onClick={() => setConfirmTeacher(teacher)}>{teacher.is_active ? "ระงับ" : "เปิดใช้งาน"}</button></td>
                </tr>
              )) : <tr><td colSpan="5" className="teachers-empty">ไม่พบข้อมูลอาจารย์</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <div className="teacher-modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget && !saving) setEditing(null); }}>
          <form className="teacher-modal" onSubmit={saveTeacher}>
            <h2>{editing === "new" ? "เพิ่มอาจารย์" : "แก้ไขข้อมูลอาจารย์"}</h2>
            <div className="field">
              <label>ชื่อ-นามสกุล<input value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} required /></label>
              <label>Username<input value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} minLength={4} maxLength={40} required /></label>
              <label>Password {editing !== "new" && <small>(เว้นว่างหากไม่ต้องการเปลี่ยน)</small>}<input type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} minLength={8} required={editing === "new"} autoComplete="new-password" /></label>
              {error && <div className="teachers-alert error">{error}</div>}
            </div>
            <div className="teacher-modal-actions"><button type="button" className="btn-secondary" onClick={() => setEditing(null)} disabled={saving}>ยกเลิก</button><button type="submit" disabled={saving}>{saving ? "กำลังบันทึก..." : "บันทึก"}</button></div>
          </form>
        </div>
      )}
      {confirmTeacher && (
        <div
          className="teacher-modal-backdrop"
          role="presentation"
          onMouseDown={e => {
            if (e.target === e.currentTarget && !saving) {
              setConfirmTeacher(null);
            }
          }}
        >
          <div className="teacher-modal teacher-confirm-modal">
            <div className="teacher-confirm-icon">
              <span>{confirmTeacher.is_active ? "!" : "✓"}</span>
            </div>

            <h2>
              {confirmTeacher.is_active ? "ยืนยันการระงับบัญชี" : "ยืนยันการเปิดใช้งานบัญชี"}
            </h2>

            <p>
              คุณต้องการ{confirmTeacher.is_active ? "ระงับ" : "เปิดใช้งาน"}
              บัญชีอาจารย์
            </p>

            <strong>
              {confirmTeacher.full_name || confirmTeacher.username}
            </strong>

            <p>
              {confirmTeacher.is_active
                ? "อาจารย์จะไม่สามารถเข้าสู่ระบบได้"
                : "อาจารย์จะสามารถเข้าสู่ระบบได้อีกครั้ง"}
            </p>

            <div className="teacher-modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setConfirmTeacher(null)}
                disabled={saving}
              >
                ยกเลิก
              </button>

              <button
                type="button"
                className={confirmTeacher.is_active ? "btn-danger" : ""}
                onClick={toggleStatus}
                disabled={saving}
              >
                {saving
                  ? "กำลังดำเนินการ..."
                  : confirmTeacher.is_active
                    ? "ยืนยันการระงับ"
                    : "ยืนยันการเปิดใช้งาน"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
