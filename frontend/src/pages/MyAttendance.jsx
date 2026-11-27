import { useState } from "react";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "")
  .replace(/\/+$/, "");

function MyAttendance() {
  const [searchType, setSearchType] = useState("student_id");
  const [searchValue, setSearchValue] = useState("");
  const [user, setUser] = useState(null);
  const [statistics, setStatistics] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSearch = async (event) => {
    event.preventDefault();

    const value = searchValue.trim();

    if (!value) {
      setError("กรุณากรอกข้อมูลที่ต้องการค้นหา");
      return;
    }

    setLoading(true);
    setError("");
    setUser(null);
    setStatistics(null);
    setHistory([]);

    try {
      const params = new URLSearchParams({
        type: searchType,
        value,
      });

      const response = await fetch(
        `${API_BASE_URL}/api/attendance/history?${params.toString()}`,
        { cache: "no-store" }
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "ไม่สามารถค้นหาประวัติได้");
      }

      setUser(data.user);
      setStatistics(data.statistics);
      setHistory(Array.isArray(data.history) ? data.history : []);
    } catch (err) {
      setError(err.message || "เกิดข้อผิดพลาดในการค้นหา");
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (value) => {
    if (!value) return "-";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "-";

    return new Intl.DateTimeFormat("th-TH", {
      dateStyle: "medium",
      timeStyle: "medium",
      timeZone: "Asia/Bangkok",
    }).format(date);
  };

  const getStatus = (status) => {
    const statusMap = {
      on_time: { label: "ตรงเวลา", className: "ok" },
      late: { label: "มาสาย", className: "warn" },
      no_class: { label: "ไม่มีวิชาในเวลานี้", className: "warn" },
      matched: { label: "พบข้อมูล", className: "ok" },
      unmatched: { label: "ไม่พบผู้ใช้", className: "warn" },
    };

    const result = statusMap[status] || {
      label: status || "-",
      className: "",
    };

    return (
      <span className={`tag ${result.className}`}>
        {result.label}
      </span>
    );
  };

  return (
    <div className="my-attendance-page">
      <div className="page-header">
        <h1>ประวัติการเข้าเรียน</h1>
      </div>

      {/* Search */}
      <div className="card my-attendance-search">
        <h2>ค้นหาประวัติของนักศึกษา</h2>

        <form onSubmit={handleSearch}>
          <div className="my-attendance-search-fields">
            <div className="my-attendance-field">
              <label htmlFor="attendance-search-type">
                ประเภทการค้นหา
              </label>

              <select
                id="attendance-search-type"
                value={searchType}
                onChange={(event) => setSearchType(event.target.value)}
              >
                <option value="student_id">Student ID</option>
                <option value="email">Email</option>
                <option value="full_name">Full Name</option>
              </select>
            </div>

            <div className="my-attendance-field">
              <label htmlFor="attendance-search-value">
                ข้อมูลสำหรับค้นหา
              </label>

              <input
                id="attendance-search-value"
                type="text"
                value={searchValue}
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder={
                  searchType === "email"
                    ? "กรอก Email"
                    : searchType === "student_id"
                    ? "กรอกรหัสนักศึกษา"
                    : "กรอกชื่อ-นามสกุล"
                }
              />
            </div>

            <button type="submit" disabled={loading}>
              {loading ? "กำลังค้นหา..." : "ค้นหา"}
            </button>
          </div>
        </form>

        {error && (
          <div className="my-attendance-error" role="alert">
            {error}
          </div>
        )}
      </div>

      {/* Student information */}
      {user && (
        <>
          <div className="card my-attendance-user">
            <h2>ข้อมูลนักศึกษา</h2>

            <div className="my-attendance-user-grid">
              <div>
                <span>รหัสนักศึกษา</span>
                <strong>{user.student_id || "-"}</strong>
              </div>

              <div>
                <span>ชื่อ-นามสกุล</span>
                <strong>{user.full_name || "-"}</strong>
              </div>

              <div>
                <span>Email</span>
                <strong>{user.email || "-"}</strong>
              </div>

              <div>
                <span>หน่วยงาน / สาขา</span>
                <strong>{user.department || "-"}</strong>
              </div>
            </div>
          </div>

          {/* Statistics */}
          <div className="my-attendance-statistics">
            <div className="card">
              <span>รายการทั้งหมด</span>
              <strong>{statistics?.total ?? 0}</strong>
            </div>

            <div className="card">
              <span>เข้าเรียนตรงเวลา</span>
              <strong className="attendance-on-time">
                {statistics?.on_time ?? 0}
              </strong>
            </div>

            <div className="card">
              <span>มาสาย</span>
              <strong className="attendance-late">
                {statistics?.late ?? 0}
              </strong>
            </div>
          </div>

          {/* Attendance history */}
          <div className="card">
            <div className="my-attendance-table-header">
              <h2>รายการประวัติการเข้าเรียน</h2>
              <span>{history.length} รายการ</span>
            </div>

            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>วันที่และเวลา</th>
                    <th>รหัสวิชา</th>
                    <th>ชื่อรายวิชา</th>
                    <th>สถานะ</th>
                  </tr>
                </thead>

                <tbody>
                  {history.length === 0 ? (
                    <tr>
                      <td colSpan="4" className="empty">
                        ยังไม่มีประวัติการเข้าเรียน
                      </td>
                    </tr>
                  ) : (
                    history.map((item) => (
                      <tr key={item.id}>
                        <td>{formatDate(item.scanned_at)}</td>
                        <td>{item.subject_code || "-"}</td>
                        <td>{item.subject_name || "-"}</td>
                        <td>{getStatus(item.status)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default MyAttendance;
