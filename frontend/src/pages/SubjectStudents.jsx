import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { adminFetch } from "../services/admin-auth.service";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

function studentName(student) {
  return student.full_name || [student.prefix, student.first_name, student.last_name].filter(Boolean).join(" ") || "ไม่ระบุชื่อ";
}

export default function SubjectStudents() {
  const { subjectId } = useParams();
  const [subject, setSubject] = useState(null);
  const [users, setUsers] = useState([]);
  const [enrollments, setEnrollments] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState(null);
  const [pendingRemoval, setPendingRemoval] = useState(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError("");
      const [subjectResponse, usersResponse] = await Promise.all([
        adminFetch(`${API_BASE_URL}/api/subjects/${subjectId}/students`, { cache: "no-store" }),
        fetch(`${API_BASE_URL}/api/users`, { cache: "no-store", credentials: "include" }),
      ]);
      const subjectData = await subjectResponse.json().catch(() => ({}));
      const usersData = await usersResponse.json().catch(() => []);
      if (!subjectResponse.ok) throw new Error(subjectData.message || "โหลดข้อมูลรายวิชาไม่สำเร็จ");
      if (!usersResponse.ok || !Array.isArray(usersData)) throw new Error(usersData.message || "โหลดรายชื่อนักศึกษาไม่สำเร็จ");
      setSubject(subjectData.subject);
      setEnrollments(Array.isArray(subjectData.students) ? subjectData.students : []);
      setUsers(usersData);
      setSelectedIds([]);
    } catch (err) {
      setError(err.message || "เกิดข้อผิดพลาดในการโหลดข้อมูล");
    } finally {
      setLoading(false);
    }
  }, [subjectId]);

  useEffect(() => { loadData(); }, [loadData]);

  const enrolledIds = useMemo(() => new Set(enrollments.map((item) => Number(item.student_id))), [enrollments]);
  const availableUsers = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return users.filter((user) => {
      if (enrolledIds.has(Number(user.id))) return false;
      if (!keyword) return true;
      return [user.student_id, user.student_no, user.full_name, user.first_name, user.last_name, user.group_name]
        .some((value) => String(value || "").toLowerCase().includes(keyword));
    });
  }, [users, enrolledIds, search]);

  const toggleStudent = (id) => {
    setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  };

  const toggleAllVisible = () => {
    const visibleIds = availableUsers.map((user) => Number(user.id));
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    setSelectedIds((current) => allSelected
      ? current.filter((id) => !visibleIds.includes(id))
      : [...new Set([...current, ...visibleIds])]);
  };

  const addStudents = async () => {
    if (!selectedIds.length) return;
    try {
      setSaving(true); setError(""); setMessage("");
      const response = await adminFetch(`${API_BASE_URL}/api/subjects/${subjectId}/students`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_ids: selectedIds }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "เพิ่มนักศึกษาไม่สำเร็จ");
      setMessage(data.message || "เพิ่มนักศึกษาสำเร็จ");
      await loadData();
    } catch (err) {
      setError(err.message || "เพิ่มนักศึกษาไม่สำเร็จ");
    } finally { setSaving(false); }
  };

  const importExcel = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setError("กรุณาเลือกไฟล์ Excel นามสกุล .xlsx");
      return;
    }
    try {
      setImporting(true); setError(""); setMessage("");
      const formData = new FormData();
      formData.append("file", file);
      const response = await adminFetch(`${API_BASE_URL}/api/subjects/${subjectId}/students/import-excel`, {
        method: "POST",
        body: formData,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "นำเข้า Excel ไม่สำเร็จ");
      const summary = `นำเข้าสำเร็จ ${data.inserted || 0} คน · ไม่พบในระบบ ${data.not_found || 0} คน · ลงทะเบียน Section นี้แล้ว ${data.already_enrolled || 0} คน · อยู่ Section อื่นของวิชานี้ ${data.other_section_count || 0} คน`;
      const blockedDetails = (data.other_section || [])
        .map((item) => `${item.student_id} (Section ${item.section_name})`)
        .join(", ");
      setMessage(blockedDetails ? `${summary}\nไม่ได้นำเข้า: ${blockedDetails}` : summary);
      await loadData();
    } catch (err) {
      setError(err.message || "นำเข้า Excel ไม่สำเร็จ");
    } finally { setImporting(false); }
  };

  const removeStudent = async () => {
    if (!pendingRemoval) return;
    const enrollment = pendingRemoval;
    try {
      setRemovingId(enrollment.id); setError(""); setMessage("");
      const response = await adminFetch(`${API_BASE_URL}/api/subjects/${subjectId}/students/${enrollment.id}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "นำออกไม่สำเร็จ");
      setMessage(data.message || "นำรายชื่อออกแล้ว");
      setPendingRemoval(null);
      await loadData();
    } catch (err) {
      setError(err.message || "นำรายชื่อออกไม่สำเร็จ");
    } finally { setRemovingId(null); }
  };

  const cardStyle = { background: "#fff", border: "1px solid #e5e7eb", borderRadius: 12, padding: 18, marginBottom: 18 };
  const tableStyle = { width: "100%", borderCollapse: "collapse", minWidth: 620 };
  const cellStyle = { padding: "11px 10px", borderBottom: "1px solid #e5e7eb", textAlign: "left" };

  return (
    <div>
      <div style={{ marginBottom: 18 }}>
        <Link to="/subjects" style={{ textDecoration: "none" }}>← กลับไปรายวิชา</Link>
        <h1 style={{ margin: "12px 0 4px" }}>จัดการนักศึกษาในรายวิชา</h1>
        {subject && <p style={{ margin: 0, color: "#64748b" }}><strong>{subject.code} - {subject.name}</strong> · Section {subject.section_name || "-"}</p>}
      </div>

      {error && <div role="alert" style={{ ...cardStyle, color: "#b91c1c", background: "#fef2f2", borderColor: "#fecaca" }}>{error}</div>}
      {message && <div role="status" style={{ ...cardStyle, color: "#166534", background: "#f0fdf4", borderColor: "#bbf7d0" }}>{message}</div>}


      <section style={cardStyle}>
        <h2 style={{ marginTop: 0 }}>นักศึกษาที่ลงทะเบียนแล้ว ({enrollments.length} คน)</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={tableStyle}>
            <thead><tr>{["ลำดับ", "รหัสนักศึกษา", "ชื่อ-นามสกุล", "กลุ่ม", "Section", "จัดการ"].map((label) => <th key={label} style={cellStyle}>{label}</th>)}</tr></thead>
            <tbody>
              {enrollments.length ? enrollments.map((item, index) => <tr key={item.id}>
                <td style={cellStyle}>{index + 1}</td>
                <td style={cellStyle}>{item.student?.student_id || item.student?.student_no || "-"}</td>
                <td style={cellStyle}>{studentName(item.student || {})}</td>
                <td style={cellStyle}>{item.student?.group_name || "-"}</td>
                <td style={cellStyle}>{item.section_name || subject.section_name || "-"}</td>
                <td style={cellStyle}><button type="button" className="btn-delete danger" disabled={removingId === item.id} onClick={() => setPendingRemoval(item)}>{removingId === item.id ? "กำลังนำออก..." : "นำออก"}</button></td>
              </tr>) : <tr><td style={cellStyle} colSpan={6}>ยังไม่มีนักศึกษาลงทะเบียนในรายวิชานี้</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {loading ? <div style={cardStyle}>กำลังโหลดข้อมูล...</div> : subject && <>
        <section style={cardStyle}>
          <h2 style={{ marginTop: 0 }}>เพิ่มนักศึกษา</h2>
          <p style={{ color: "#64748b", marginTop: -6 }}>เลือกนักศึกษาที่ต้องการลงทะเบียนในรายวิชาและ Section นี้</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginBottom: 12 }}>
            <label
              title="เลือกไฟล์ Excel (.xlsx) เพื่อนำเข้ารายชื่อนักศึกษา"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                padding: "10px 14px",
                border: "1px solid #2563eb",
                borderRadius: 8,
                background: importing ? "#93c5fd" : "#2563eb",
                color: "#ffffff",
                fontWeight: 600,
                cursor: importing || saving ? "not-allowed" : "pointer",
                opacity: importing || saving ? 0.65 : 1,
                whiteSpace: "nowrap",
              }}
            >
              {importing ? "กำลังนำเข้า Excel..." : "นำเข้าจาก Excel"}
              <input
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={importExcel}
                disabled={importing || saving}
                style={{ display: "none" }}
              />
            </label>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ค้นหารหัสนักศึกษา ชื่อ หรือกลุ่ม" style={{ flex: "1 1 260px", maxWidth: 460, padding: "10px 12px", border: "1px solid #cbd5e1", borderRadius: 8 }} />
            <button type="button" className="btn-secondary" onClick={toggleAllVisible} disabled={!availableUsers.length}>
              {availableUsers.length > 0 && availableUsers.every((user) => selectedIds.includes(Number(user.id))) ? "ยกเลิกเลือกทั้งหมด" : "เลือกทั้งหมดที่แสดง"}
            </button>
            <button type="button" className="btn-edit" onClick={addStudents} disabled={!selectedIds.length || saving}>
              {saving ? "กำลังบันทึก..." : `เพิ่มนักศึกษาที่เลือก (${selectedIds.length})`}
            </button>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={tableStyle}>
              <thead><tr>{["เลือก", "รหัสนักศึกษา", "ชื่อ-นามสกุล", "กลุ่ม"].map((label) => <th key={label} style={cellStyle}>{label}</th>)}</tr></thead>
              <tbody>
                {availableUsers.length ? availableUsers.map((user) => <tr key={user.id}>
                  <td style={cellStyle}><input type="checkbox" checked={selectedIds.includes(Number(user.id))} onChange={() => toggleStudent(Number(user.id))} aria-label={`เลือก ${studentName(user)}`} /></td>
                  <td style={cellStyle}>{user.student_id || user.student_no || "-"}</td>
                  <td style={cellStyle}>{studentName(user)}</td>
                  <td style={cellStyle}>{user.group_name || "-"}</td>
                </tr>) : <tr><td style={cellStyle} colSpan={4}>ไม่มีนักศึกษาที่ยังไม่ได้ลงทะเบียน</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </>}

      {pendingRemoval && (
        <div
          role="presentation"
          onClick={() => removingId === null && setPendingRemoval(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            background: "rgba(15, 23, 42, 0.55)",
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-student-title"
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 420,
              background: "#fff",
              borderRadius: 14,
              padding: 24,
              boxShadow: "0 20px 50px rgba(0,0,0,.22)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
              <div style={{
                width: 42, height: 42, borderRadius: "50%",
                display: "grid", placeItems: "center",
                background: "#fef2f2", color: "#dc2626",
                fontSize: 22, fontWeight: 700,
              }}>!</div>
              <h2 id="remove-student-title" style={{ margin: 0, fontSize: 20 }}>ยืนยันการนำรายชื่อออก</h2>
            </div>
            <p style={{ color: "#475569", lineHeight: 1.6, margin: "12px 0 22px" }}>
              ต้องการนำ <strong>{studentName(pendingRemoval.student || {})}</strong>
              {" "}ออกจากรายวิชานี้ใช่หรือไม่?
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={removingId !== null}
                onClick={() => setPendingRemoval(null)}
                style={{ padding: "9px 16px", borderRadius: 8 }}
              >
                ยกเลิก
              </button>
              <button
                type="button"
                className="btn-delete danger"
                disabled={removingId !== null}
                onClick={removeStudent}
                style={{ padding: "9px 16px", borderRadius: 8 }}
              >
                {removingId === pendingRemoval.id ? "กำลังนำออก..." : "ยืนยันนำออก"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
