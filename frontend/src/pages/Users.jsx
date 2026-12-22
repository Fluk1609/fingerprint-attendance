import { useCallback, useEffect, useState } from "react";
import {
  scannerRequest,
  getScannerEnrollmentToken,
} from "../services/scanner-agent.service";
import { adminFetch } from "../services/admin-auth.service";

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || ""
).replace(/\/+$/, "");

function Users() {
  const [formData, setFormData] = useState({
    student_no: "",
    student_id: "",
    prefix: "",
    first_name: "",
    last_name: "",
    full_name: "",
    email: "",
    department: "",
    group_id: "",
  });

  const [excelFile, setExcelFile] = useState(null);
  const [users, setUsers] = useState([]);
  const [groups, setGroups] = useState([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);

  const [error, setError] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const [importError, setImportError] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [enrollingUserId, setEnrollingUserId] = useState(null);
  const [enrollDialog, setEnrollDialog] = useState(null);
  const [successDialog, setSuccessDialog] = useState(null);
  const [restartEnrollDialog, setRestartEnrollDialog] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;

  // Load Users and Sections
  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const [usersResponse, groupsResponse] = await Promise.all([
        fetch(`${API_BASE_URL}/api/users`, {
          cache: "no-store",
        }),
        fetch(`${API_BASE_URL}/api/groups`, {
          cache: "no-store",
        }),
      ]);

      if (!usersResponse.ok) {
        throw new Error(`Users API HTTP ${usersResponse.status}`);
      }

      if (!groupsResponse.ok) {
        throw new Error(`Groups API HTTP ${groupsResponse.status}`);
      }

      const [usersData, groupsData] = await Promise.all([
        usersResponse.json(),
        groupsResponse.json(),
      ]);

      setUsers(Array.isArray(usersData) ? usersData : []);
      setGroups(Array.isArray(groupsData) ? groupsData : []);
    } catch (err) {
      console.error("Unable to load users:", err);
      setError("ไม่สามารถโหลดข้อมูลผู้ใช้งานได้");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Handle form change
  const handleChange = (event) => {
    const { name, value } = event.target;

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));

    setFormMessage("");
  };

  // Handle Excel file
  const handleExcelChange = (event) => {
    setExcelFile(event.target.files?.[0] ?? null);
    setImportMessage("");
    setImportError(false);
  };

  // Import Users from Excel
  const handleImport = async (event) => {
    event.preventDefault();

    if (!excelFile) {
      setImportMessage("กรุณาเลือกไฟล์ Excel");
      setImportError(true);
      return;
    }

    try {
      setImporting(true);
      setImportMessage("");
      setImportError(false);

      const formData = new FormData();
      formData.append("excel_file", excelFile);

      const response = await adminFetch(
        `${API_BASE_URL}/api/users/import`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        const errorDetails = data.errors
          ?.slice(0, 10)
          .map((item) => `แถว ${item.row}: ${item.message}`)
          .join("\n");

        throw new Error(
          errorDetails
            ? `${data.message}\n${errorDetails}`
            : data.message || "ไม่สามารถ Import ผู้ใช้ได้"
        );
      }

      const result = data.result || {};

      const message =
        `Import เสร็จสิ้น ` +
        `เพิ่มใหม่ ${result.inserted ?? 0} คน ` +
        `อัปเดต ${result.updated ?? 0} คน ` +
        `ข้าม ${result.skipped ?? 0} คน `;

      const errorDetails = result.errors
        ?.slice(0, 10)
        .map((item) => `แถว ${item.row}: ${item.message}`)
        .join("\n");

      setImportMessage("");
      setImportError(false);

      setExcelFile(null);
      event.target.reset();

      await fetchData();

      setSuccessDialog({
        title: result.errors?.length ? "Import เสร็จสิ้น (มีบางรายการผิดพลาด)" : "Import สำเร็จ!",
        message: errorDetails ? `${message}\n\n${errorDetails}` : message,
      });
    } catch (err) {
      console.error("Import users error:", err);
      setImportMessage(
        err.message || "เกิดข้อผิดพลาดในการ Import ผู้ใช้"
      );
      setImportError(true);
    } finally {
      setImporting(false);
    }
  };

  // Create User without fingerprint enrollment
  const handleSubmit = async (event) => {
    event.preventDefault();

    if (
      !formData.student_id.trim() ||
      !formData.first_name.trim() ||
      !formData.last_name.trim()
    ) {
      setFormMessage("กรุณากรอกรหัสนักศึกษา ชื่อ และนามสกุล");
      return;
    }

    if (!formData.group_id) {
      setFormMessage("กรุณาเลือกกลุ่มเรียน");
      return;
    }

    try {
      setSaving(true);
      setFormMessage("");

      const studentId = formData.student_id.trim();

      const fullName = [
        formData.prefix.trim(),
        formData.first_name.trim(),
        formData.last_name.trim(),
      ]
        .filter(Boolean)
        .join(" ");

      const response = await adminFetch(`${API_BASE_URL}/api/users`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          student_no: formData.student_no,
          student_id: studentId,
          prefix: formData.prefix.trim(),
          first_name: formData.first_name.trim(),
          last_name: formData.last_name.trim(),
          full_name: fullName,
          email: formData.email.trim().toLowerCase(),
          department: formData.department.trim(),
          group_id: formData.group_id,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "ไม่สามารถบันทึกผู้ใช้ได้");
      }

      setFormData({
        student_no: "",
        student_id: "",
        prefix: "",
        first_name: "",
        last_name: "",
        full_name: "",
        email: "",
        department: "",
        group_id: "",
      });

      await fetchData();

      setSuccessDialog({
        title: "บันทึกผู้ใช้สำเร็จ!",
        message: `เพิ่มข้อมูล ${studentId} เรียบร้อยแล้ว`,
      });
    } catch (err) {
      console.error("Create user error:", err);
      setFormMessage(err.message || "เกิดข้อผิดพลาดในการบันทึก");
    } finally {
      setSaving(false);
    }
  };

  // Enroll fingerprint through the local Scanner Agent.
  // Every enrollment endpoint must receive the short-lived admin token.
  const handleEnroll = async (user, fingerprintType = "primary", restart = false) => {
    const session = await adminFetch(`${API_BASE_URL}/api/admin/auth/me`, { method: "GET" });
    if (!session.ok) return;
    if (enrollingUserId !== null) return;

    const fingerprintLabel = fingerprintType === "backup" ? "นิ้วสำรอง" : "นิ้วหลัก";
    let enrollmentToken = null;

    try {
      setEnrollingUserId(user.id);
      setEnrollDialog({
        status: "loading",
        title: `ลงทะเบียน${fingerprintLabel}`,
        message: `กำลังเตรียมลงทะเบียน${fingerprintLabel}ของ ${user.full_name}...`,
        userName: user.full_name,
        fingerprintLabel,
        scanCount: 0,
      });

      enrollmentToken = await getScannerEnrollmentToken();

      if (restart) {
        await scannerRequest("/api/scanner/enroll/cancel", {
          method: "POST",
          enrollmentToken,
        });
      }

      await scannerRequest("/api/scanner/enroll/start", {
        method: "POST",
        enrollmentToken,
        body: JSON.stringify({
          user_id: user.id,
          fingerprint_type: fingerprintType,
        }),
      });

      for (let scan = 1; scan <= 3; scan += 1) {
        setEnrollDialog((prev) => ({
          ...prev,
          status: "loading",
          message: `กรุณาวาง${fingerprintLabel}ของ ${user.full_name} บนเครื่องสแกน`,
          scanCount: scan,
        }));

        const captureData = await scannerRequest(
          "/api/scanner/enroll/capture",
          { method: "POST", enrollmentToken }
        );

        setEnrollDialog((prev) => ({
          ...prev,
          message: `สแกนสำเร็จ ${captureData.scan_count ?? scan}/3 ครั้ง`,
          scanCount: captureData.scan_count ?? scan,
        }));
      }

      setEnrollDialog((prev) => ({
        ...prev,
        status: "loading",
        message: "กำลังรวม Template และบันทึกลงฐานข้อมูล...",
        scanCount: 3,
      }));

      await scannerRequest("/api/scanner/enroll/finish", {
        method: "POST",
        enrollmentToken,
      });

      setFormMessage("");
      await fetchData();

      setEnrollDialog({
        status: "success",
        title: "ลงทะเบียนลายนิ้วมือสำเร็จ!",
        message: `ลงทะเบียน${fingerprintLabel}ของ ${user.full_name} เรียบร้อยแล้ว`,
        userName: user.full_name,
        fingerprintLabel,
        scanCount: 3,
      });
    } catch (err) {
      console.error("Fingerprint enrollment error:", err);

      if (err.status === 409 && !restart) {
        setEnrollDialog(null);
        setRestartEnrollDialog({ user, fingerprintType });
        return;
      }

      const errorMessage = err.status === 401
        ? "กรุณาเข้าสู่ระบบใหม่หรือตรวจสอบสิทธิ์ผู้ดูแลระบบ"
        : err.message || "เกิดข้อผิดพลาดในการลงทะเบียน";

      setEnrollDialog({
        status: "error",
        title: "ลงทะเบียนลายนิ้วมือไม่สำเร็จ",
        message: errorMessage,
        userName: user.full_name,
        fingerprintLabel,
        scanCount: 0,
      });

      if (err.status !== 409 && enrollmentToken) {
        try {
          await scannerRequest("/api/scanner/enroll/cancel", {
            method: "POST",
            enrollmentToken,
          });
        } catch (cancelError) {
          console.warn("Unable to cancel fingerprint enrollment:", cancelError);
        }
      }
    } finally {
      setEnrollingUserId(null);
    }
  };

  const handleConfirmRestartEnrollment = async () => {
    const { user, fingerprintType } = restartEnrollDialog || {};
    if (!user) return;

    setRestartEnrollDialog(null);
    await handleEnroll(user, fingerprintType || "primary", true);
  };

  // Delete user
  const handleDelete = (user) => {
    setConfirmDialog({
      user,
      title: "ยืนยันการลบผู้ใช้",
      message: `ต้องการลบผู้ใช้ ${user.full_name} (${user.student_id}) ใช่หรือไม่?`,
      confirmText: "ยืนยันการลบ",
    });
  };

  const handleConfirmDelete = async () => {
    if (!confirmDialog?.user) return;

    const user = confirmDialog.user;

    try {
      setDeleting(true);
      setError("");
      setFormMessage("");

      const response = await adminFetch(
        `${API_BASE_URL}/api/users/${user.id}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "ไม่สามารถลบผู้ใช้ได้");
      }

      setConfirmDialog(null);
      await fetchData();
      setSuccessDialog({
        title: "ลบผู้ใช้สำเร็จ!",
        message: data.message || `ลบข้อมูล ${user.full_name} (${user.student_id}) เรียบร้อยแล้ว`,
      });
    } catch (err) {
      setError(err.message || "เกิดข้อผิดพลาดในการลบผู้ใช้");
    } finally {
      setDeleting(false);
    }
  };

  // Format date
  const formatDate = (value) => {
    if (!value) return "-";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "-";

    return new Intl.DateTimeFormat("th-TH", {
      timeZone: "Asia/Bangkok",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  };

  const filteredUsers = users.filter((user) => {
    const keyword = searchTerm.trim().toLowerCase();
    if (!keyword) return true;

    return [
      user.student_no,
      user.student_id,
      user.prefix,
      user.first_name,
      user.last_name,
      user.full_name,
      user.email,
      user.department,
      user.group_name,
      user.fingerprint_id ? "มีนิ้วหลัก" : "ยังไม่มีนิ้วหลัก",
      user.fingerprint_id_backup ? "มีนิ้วสำรอง" : "ยังไม่มีนิ้วสำรอง",
    ].some((value) =>
      String(value ?? "").toLowerCase().includes(keyword)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / ITEMS_PER_PAGE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedUsers = filteredUsers.slice(
    (safeCurrentPage - 1) * ITEMS_PER_PAGE,
    safeCurrentPage * ITEMS_PER_PAGE
  );

  return (
    <>
      <div className="page-header">
        <h1>จัดการผู้ใช้งาน</h1>
      </div>

      {/* Import Excel */}
      <div className="card">
        <h2>นำเข้ารายชื่อจาก Excel</h2>

        <p className="hint">
          รองรับไฟล์ Excel ที่มีคอลัมน์ เลขที่, เลขนศ, คำนำหน้า,
          ชื่อ, นามสกุล, สาขา และกลุ่มเรียน
          รวมถึงรูปแบบ Header ภาษาอังกฤษเดิม
        </p>

        <form
          className="form-grid"
          onSubmit={handleImport}
        >
          <div className="field">
            <label htmlFor="excel_file">
              เลือกไฟล์ Excel
            </label>

            <input
              type="file"
              id="excel_file"
              name="excel_file"
              accept=".xlsx,.xlsm"
              onChange={handleExcelChange}
              disabled={importing}
              required
            />
          </div>

          <div className="field submit">
            <button
              type="submit"
              disabled={!excelFile || importing}
            >
              {importing ? "กำลัง Import..." : "Import Excel"}
            </button>
          </div>

          {importMessage && (
            <div className="field full-width">
              <p
                className={importError ? "flash error" : "flash success"}
                role={importError ? "alert" : "status"}
                style={{ whiteSpace: "pre-line" }}
              >
                {importMessage}
              </p>
            </div>
          )}
        </form>
      </div>

      {/* Add User */}
      <div className="card">
        <h2>เพิ่มผู้ใช้ใหม่ / ลงทะเบียนลายนิ้วมือ</h2>

        <form className="form-grid" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="student_id">
              รหัสนักศึกษา{" "}
              <span style={{ color: "red" }}>*</span>
            </label>

            <input
              type="text"
              id="student_id"
              name="student_id"
              placeholder="รหัสนักศึกษา"
              value={formData.student_id}
              onChange={handleChange}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="student_no">เลขที่</label>
            <input
              type="number"
              id="student_no"
              name="student_no"
              placeholder="เลขที่ในกลุ่มเรียน"
              value={formData.student_no}
              onChange={handleChange}
            />
          </div>

          <div className="field">
            <label htmlFor="prefix">คำนำหน้า</label>
            <select
              id="prefix"
              name="prefix"
              value={formData.prefix}
              onChange={handleChange}
            >
              <option value="">-- เลือกคำนำหน้า --</option>
              <option value="นาย">นาย</option>
              <option value="นางสาว">นางสาว</option>
              <option value="นาง">นาง</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="first_name">
              ชื่อ <span style={{ color: "red" }}>*</span>
            </label>
            <input
              type="text"
              id="first_name"
              name="first_name"
              placeholder="ชื่อ"
              value={formData.first_name}
              onChange={handleChange}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="last_name">
              นามสกุล <span style={{ color: "red" }}>*</span>
            </label>
            <input
              type="text"
              id="last_name"
              name="last_name"
              placeholder="นามสกุล"
              value={formData.last_name}
              onChange={handleChange}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="department">
              หน่วยงาน/คณะ/สาขา
            </label>

            <input
              type="text"
              id="department"
              name="department"
              placeholder="หน่วยงาน/คณะ/สาขา"
              value={formData.department}
              onChange={handleChange}
            />
          </div>

          <div className="field">
            <label htmlFor="group_id">
              กลุ่มเรียน
            </label>

            <select
              id="group_id"
              name="group_id"
              value={formData.group_id}
              onChange={handleChange}
              required
            >
              <option value="">
                -- เลือกกลุ่มเรียน --
              </option>

              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </div>

          {/* <div className="field full-width">
            <button type="button" disabled>
              ลงทะเบียนลายนิ้วมือหลังบันทึกผู้ใช้
            </button>

            <p className="hint">
              ขณะนี้สามารถบันทึกข้อมูลผู้ใช้ได้โดยไม่ต้องสแกนลายนิ้วมือ
              สามารถลงทะเบียนลายนิ้วมือภายหลังได้
            </p>
          </div> */}

          <div className="field submit">
            <button type="submit" disabled={saving}>
              {saving ? "กำลังบันทึก..." : "บันทึกผู้ใช้"}
            </button>

            {formMessage && (
              <p className="hint" role="status">
                {formMessage}
              </p>
            )}
          </div>
        </form>
      </div>

      {/* User List */}
      <div className="card">
        <h2>
          รายชื่อผู้ใช้ทั้งหมด ({filteredUsers.length})
        </h2>
        <div
          className="table-toolbar"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            margin: "12px 0",
          }}
        >
          <input
            type="search"
            value={searchTerm}
            onChange={(event) => {
              setSearchTerm(event.target.value);
              setCurrentPage(1);
            }}
            placeholder="ค้นหารหัส ชื่อ หน่วยงาน หรือ Section..."
            aria-label="ค้นหาผู้ใช้"
            style={{
              flex: "1 1 280px",
              maxWidth: "420px",
              padding: "10px 12px",
              border: "1px solid #d1d5db",
              borderRadius: "8px",
            }}
          />
          <span className="hint">
            แสดง {paginatedUsers.length} จาก {filteredUsers.length} รายการ
          </span>
        </div>
        {error && (
          <p className="hint" role="alert">
            {error}
          </p>
        )}

        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>เลขที่</th>
                <th>รหัสนักศึกษา</th>
                <th>คำนำหน้า</th>
                <th>ชื่อ</th>
                <th>นามสกุล</th>
                <th>สาขา</th>
                <th>กลุ่มเรียน</th>
                <th>สถานะลายนิ้วมือ</th>
                <th>ลงทะเบียนเมื่อ</th>
                <th>จัดการ</th>
                <th></th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="10" className="empty">
                    กำลังโหลดข้อมูล...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan="10" className="empty">
                    ยังไม่มีผู้ใช้ในระบบ
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((user) => (
                  <tr key={user.id}>
                    <td data-label="เลขที่">{user.student_no ?? "-"}</td>
                    <td data-label="รหัสนักศึกษา">{user.student_id ?? "-"}</td>
                    <td data-label="คำนำหน้า">{user.prefix ?? "-"}</td>
                    <td data-label="ชื่อ">{user.first_name ?? "-"}</td>
                    <td data-label="นามสกุล">{user.last_name ?? "-"}</td>
                    <td data-label="สาขา">{user.department ?? "-"}</td>
                    <td data-label="กลุ่มเรียน">{user.group_name ?? "-"}</td>
                    <td data-label="สถานะลายนิ้วมือ">
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <span style={{ color: user.fingerprint_id ? "#15803d" : "#b91c1c" }}>
                          นิ้วหลัก: {user.fingerprint_id ? "ลงทะเบียนแล้ว" : "ยังไม่ลงทะเบียน"}
                        </span>
                        <span style={{ color: user.fingerprint_id_backup ? "#15803d" : "#b91c1c" }}>
                          นิ้วสำรอง: {user.fingerprint_id_backup ? "ลงทะเบียนแล้ว" : "ยังไม่ลงทะเบียน"}
                        </span>
                      </div>
                    </td>
                    <td data-label="ลงทะเบียนเมื่อ">{formatDate(user.created_at)}</td>

                    <td data-label="จัดการ">
                      <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: "150px" }}>
                        <button
                          type="button"
                          className="btn-enroll"
                          disabled={enrollingUserId !== null}
                          onClick={() => handleEnroll(user, "primary")}
                        >
                          {enrollingUserId === user.id ? "กำลังลงทะเบียน..." : "ลงทะเบียนนิ้วหลัก"}
                        </button>
                        <button
                          type="button"
                          className="btn-enroll"
                          disabled={enrollingUserId !== null}
                          onClick={() => handleEnroll(user, "backup")}
                        >
                          {enrollingUserId === user.id ? "กำลังลงทะเบียน..." : "ลงทะเบียนนิ้วสำรอง"}
                        </button>
                      </div>
                    </td>

                    <td data-label="ลบ">
                      <button
                        type="button"
                        className="btn-delete danger"
                        onClick={() => handleDelete(user)}
                      >
                        ลบ
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {filteredUsers.length > 0 && (
          <div
            className="table-pagination"
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              marginTop: "16px",
            }}
          >
            <span className="hint">
              หน้า {safeCurrentPage} / {totalPages}
            </span>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                disabled={safeCurrentPage === 1}
              >
                ก่อนหน้า
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                disabled={safeCurrentPage === totalPages}
              >
                ถัดไป
              </button>
            </div>
          </div>
        )}
        {enrollDialog && (
          <div className="confirm-modal-overlay">
            <div className={`confirm-modal ${enrollDialog.status === "success" ? "success-modal" : ""}`}>
              {enrollDialog.status === "loading" ? (
                <>
                  <div className="enroll-progress-spinner" aria-hidden="true" />
                  <h2>{enrollDialog.title}</h2>
                  <p>{enrollDialog.message}</p>
                  <div className="enroll-progress-count">
                    <strong>{enrollDialog.scanCount}/3</strong>
                    <span>สแกนลายนิ้วมือ</span>
                  </div>
                  <div className="enroll-progress-track">
                    <div style={{ width: `${(enrollDialog.scanCount / 3) * 100}%` }} />
                  </div>
                  <p className="hint">กรุณาทำตามคำแนะนำและวางนิ้วบนเครื่องสแกน</p>
                </>
              ) : (
                <>
                  <div className={enrollDialog.status === "success" ? "success-modal-icon" : "confirm-modal-icon"}>
                    {enrollDialog.status === "success" ? "✓" : "!"}
                  </div>
                  <h2>{enrollDialog.title}</h2>
                  <p>{enrollDialog.message}</p>
                  <div className="confirm-modal-actions">
                    <button type="button" onClick={() => setEnrollDialog(null)}>
                      ตกลง
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {restartEnrollDialog && (
          <div
            className="confirm-modal-overlay"
            onClick={() => setRestartEnrollDialog(null)}
          >
            <div
              className="confirm-modal"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="confirm-modal-icon">!</div>

              <h2>มีรายการลงทะเบียนลายนิ้วมือค้างอยู่</h2>

              <p>
                พบรายการลงทะเบียนก่อนหน้าที่ยังไม่เสร็จสมบูรณ์
                ต้องการยกเลิกรายการเดิมและเริ่มลงทะเบียน
                {restartEnrollDialog.fingerprintType === "backup" ? "นิ้วสำรอง" : "นิ้วหลัก"}ของ{" "}
                <strong>{restartEnrollDialog.user?.full_name}</strong> ใหม่หรือไม่?
              </p>

              <div className="confirm-modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setRestartEnrollDialog(null)}
                >
                  ยกเลิก
                </button>

                <button
                  type="button"
                  onClick={handleConfirmRestartEnrollment}
                >
                  ลงทะเบียนใหม่
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmDialog && (
          <div
            className="confirm-modal-overlay"
            onClick={() => {
              if (!deleting) setConfirmDialog(null);
            }}
          >
            <div
              className="confirm-modal"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="confirm-modal-icon">!</div>

              <h2>{confirmDialog.title}</h2>

              <p>{confirmDialog.message}</p>

              <div className="confirm-modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setConfirmDialog(null)}
                  disabled={deleting}
                >
                  ยกเลิก
                </button>

                <button
                  type="button"
                  className="btn-danger"
                  onClick={handleConfirmDelete}
                  disabled={deleting}
                >
                  {deleting ? "กำลังลบ..." : confirmDialog.confirmText}
                </button>
              </div>
            </div>
          </div>
        )}
        {successDialog && (
          <div className="confirm-modal-overlay">
            <div className="confirm-modal success-modal">
              <div className="success-modal-icon">
                ✓
              </div>

              <h2>{successDialog.title}</h2>

              <p style={{ whiteSpace: "pre-line" }}>{successDialog.message}</p>

              <div className="confirm-modal-actions">
                <button
                  type="button"
                  onClick={() => setSuccessDialog(null)}
                >
                  ตกลง
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

export default Users;
