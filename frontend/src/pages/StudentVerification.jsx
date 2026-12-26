import { useEffect, useState } from "react";
import {
  getScannerHealth,
  verifyStudentFingerprint,
} from "../services/scanner-agent.service";

function StudentVerification() {
  const [scanner, setScanner] = useState({ checking: true, connected: false, message: "กำลังตรวจสอบเครื่องสแกน..." });
  const [scanning, setScanning] = useState(false);
  const [message, setMessage] = useState("กดปุ่มเริ่มสแกน แล้ววางนิ้วบนเครื่องสแกน");
  const [student, setStudent] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [error, setError] = useState("");
  const [attendanceSummary, setAttendanceSummary] = useState({
    total: {
      on_time: 0,
      late: 0,
      absent: 0,
    },
    subjects: [],
  });

  const refreshScanner = async () => {
    setScanner((current) => ({ ...current, checking: true }));
    try {
      const result = await getScannerHealth();
      setScanner({
        checking: false,
        connected: Boolean(result.connected),
        message: result.message || (result.connected ? "เครื่องสแกนพร้อมใช้งาน" : "ไม่พบเครื่องสแกน"),
      });
    } catch (err) {
      setScanner({ checking: false, connected: false, message: err.message || "ไม่สามารถเชื่อมต่อ Scanner Agent ได้" });
    }
  };

  useEffect(() => { refreshScanner(); }, []);

  const handleScan = async () => {
    if (scanning) return;
    setScanning(true);
    setError("");
    setStudent(null);
    setSubjects([]);
    setAttendanceSummary({
      total: {
        on_time: 0,
        late: 0,
        absent: 0,
      },
      subjects: [],
    });
    setMessage("กำลังรอสแกนลายนิ้วมือ... กรุณาวางนิ้วบนเครื่องสแกน");
    try {
      const result = await verifyStudentFingerprint();
      if (!result?.success || !result.user) throw new Error(result?.message || "ไม่สามารถตรวจสอบข้อมูลนักศึกษาได้");
      setStudent(result.user);
      setSubjects(Array.isArray(result.subjects) ? result.subjects : []);

      setAttendanceSummary(
        result.attendance_summary || {
          total: {
            on_time: 0,
            late: 0,
            absent: 0,
          },
          subjects: [],
        }
      );

      setMessage(result.message || "ตรวจสอบข้อมูลสำเร็จ");
    } catch (err) {
      setError(err.message || "เกิดข้อผิดพลาดระหว่างตรวจสอบข้อมูล");
      setMessage("ตรวจสอบไม่สำเร็จ");
    } finally {
      setScanning(false);
    }
  };

  const formatTime = (value) => value ? String(value).slice(0, 5) : "-";
  const formatDays = (value) => Array.isArray(value) ? value.join(", ") || "-" : value || "-";

  return (
    <div className="student-verification-page">
      <div className="page-header">
        <div>
          <h1>ตรวจสอบข้อมูลนักศึกษา</h1>
          <p className="hint">สแกนลายนิ้วมือเพื่อแสดงข้อมูลนักศึกษาและรายวิชาที่ลงทะเบียน</p>
        </div>
      </div>

      <section className="card" style={{ padding: "1.25rem", marginBottom: "1rem" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <strong>สถานะเครื่องสแกน</strong>
            <p role="status" style={{ margin: "0.4rem 0 0", color: scanner.connected ? "#15803d" : "#b45309" }}>
              ● {scanner.checking ? "กำลังตรวจสอบ..." : scanner.message}
            </p>
          </div>
          <button type="button" className="btn-secondary" onClick={refreshScanner} disabled={scanner.checking || scanning}>ตรวจสอบเครื่องสแกน</button>
        </div>
        <div style={{ textAlign: "center", padding: "2rem 1rem 1rem" }}>
          <div aria-hidden="true" style={{ fontSize: "4rem", lineHeight: 1.2 }}>👆</div>
          <h2 style={{ marginBottom: "0.5rem" }}>ยืนยันตัวตนด้วยลายนิ้วมือ</h2>
          <p className="hint">{message}</p>
          <button type="button" className="btn-primary" onClick={handleScan} disabled={!scanner.connected || scanning}>
            {scanning ? "กำลังสแกน..." : "เริ่มสแกนลายนิ้วมือ"}
          </button>
        </div>
        {error && <p role="alert" style={{ color: "#dc2626", marginBottom: 0 }}>{error}</p>}
      </section>

      {student && <>
        <section className="card" style={{ padding: "1.25rem", marginBottom: "1rem" }}>
          <div className="page-header">
            <h2 style={{ margin: 0 }}>ข้อมูลนักศึกษา</h2>
            <span className="tag ok">ยืนยันตัวตนสำเร็จ</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem" }}>
            {[
              ["รหัสนักศึกษา", student.student_id],
              ["ชื่อ-นามสกุล", student.full_name],
              ["สาขา / หน่วยงาน", student.department],
              ["Group", student.group_name],
              ["User ID", student.id],
              ["ลายนิ้วมือหลัก", student.has_primary_fingerprint ? "ลงทะเบียนแล้ว" : "ยังไม่ลงทะเบียน"],
              ["ลายนิ้วมือสำรอง", student.has_backup_fingerprint ? "ลงทะเบียนแล้ว" : "ยังไม่ลงทะเบียน"],
            ].map(([label, value]) => (
              <div key={label}>
                <div className="hint" style={{ marginBottom: "0.25rem" }}>{label}</div>
                <strong>{value ?? "-"}</strong>
              </div>
            ))}
          </div>
        </section>

        <section className="card" style={{ padding: "1.25rem", marginBottom: "1rem" }}>
          <div className="page-header">
            <h2 style={{ margin: 0 }}>สรุปการเข้าเรียน</h2>
            <span className="badge">
              {attendanceSummary.subjects?.length || 0} วิชา
            </span>
          </div>

          {/* ภาพรวมทุกวิชา */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
              gap: "1rem",
              marginTop: "1rem",
            }}
          >
            {[
              {
                label: "เข้าเรียนตรงเวลา",
                value: attendanceSummary.total?.on_time,
                color: "#15803d",
                background: "#dcfce7",
              },
              {
                label: "เข้าเรียนสาย",
                value: attendanceSummary.total?.late,
                color: "#b45309",
                background: "#fef3c7",
              },
              {
                label: "ขาดเรียน",
                value: attendanceSummary.total?.absent,
                color: "#dc2626",
                background: "#fee2e2",
              },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  padding: "1.25rem",
                  borderRadius: "12px",
                  background: item.background,
                  textAlign: "center",
                }}
              >
                <div style={{ color: item.color, fontSize: "2rem", fontWeight: 700 }}>
                  {item.value ?? 0}
                </div>
                <div style={{ color: item.color, fontWeight: 600 }}>
                  {item.label}
                </div>
              </div>
            ))}
          </div>

          {/* แยกตามรายวิชา */}
          <h3 style={{ marginTop: "1.5rem", marginBottom: "1rem" }}>
            รายละเอียดการเข้าเรียนรายวิชา
          </h3>

          {!attendanceSummary.subjects?.length ? (
            <p className="empty">ยังไม่มีข้อมูลสรุปการเข้าเรียน</p>
          ) : (
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>รหัสวิชา</th>
                    <th>ชื่อวิชา</th>
                    <th>Section</th>
                    <th style={{ color: "#15803d" }}>ตรงเวลา</th>
                    <th style={{ color: "#b45309" }}>สาย</th>
                    <th style={{ color: "#dc2626" }}>ขาด</th>
                  </tr>
                </thead>

                <tbody>
                  {attendanceSummary.subjects.map((item) => (
                    <tr key={item.subject_id}>
                      <td>{item.code ?? "-"}</td>
                      <td>{item.name ?? "-"}</td>
                      <td>{item.section_name ?? "-"}</td>
                      <td style={{ color: "#15803d", fontWeight: 600 }}>
                        {item.on_time ?? 0}
                      </td>
                      <td style={{ color: "#b45309", fontWeight: 600 }}>
                        {item.late ?? 0}
                      </td>
                      <td style={{ color: "#dc2626", fontWeight: 600 }}>
                        {item.absent ?? 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card" style={{ padding: "1.25rem" }}>
          <div className="page-header">
            <h2 style={{ margin: 0 }}>รายวิชาที่ลงทะเบียน</h2>
            <span className="badge">{subjects.length} วิชา</span>
          </div>
          {subjects.length === 0 ? <p className="empty">ยังไม่มีรายวิชาที่ลงทะเบียน</p> : (
            <div className="table-container">
              <table className="data-table">
                <thead><tr>
                  <th>รหัสวิชา</th><th>ชื่อวิชา</th><th>Section ที่ลงทะเบียน</th>
                  <th>วันเรียน</th><th>เวลาเรียน</th><th>ตรวจสอบ Section</th>
                </tr></thead>
                <tbody>{subjects.map((subject) => (
                  <tr key={subject.enrollment_id ?? `${subject.subject_id}-${subject.section_name}`}>
                    <td>{subject.code ?? "-"}</td>
                    <td>{subject.name ?? "-"}</td>
                    <td>{subject.section_name ?? "-"}</td>
                    <td>{formatDays(subject.class_days)}</td>
                    <td>{formatTime(subject.start_time)} - {formatTime(subject.end_time)}</td>
                    <td><span className={`tag ${subject.section_matches ? "ok" : "warn"}`}>
                      {subject.section_matches ? "ตรงกับรายวิชา" : "Section ไม่ตรง"}
                    </span></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      </>}
    </div>
  );
}

export default StudentVerification;
