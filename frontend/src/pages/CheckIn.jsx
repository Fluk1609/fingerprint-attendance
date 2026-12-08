import { useEffect, useRef, useState } from "react";

import { scannerRequest } from "../services/scanner-agent.service";

import {
    formatScanDate,
    getThaiDateString,
    getTodayThaiDateString,
} from "../services/legacy";

const API_BASE_URL = (
    import.meta.env.VITE_API_BASE_URL || ""
).replace(/\/+$/, "");


function CheckIn() {
    const [currentSubject, setCurrentSubject] = useState(null);
    const [currentSemester, setCurrentSemester] = useState(null);

    const [scans, setScans] = useState([]);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [scanning, setScanning] = useState(false);
    const [scanMessage, setScanMessage] = useState("");
    const [scanDialog, setScanDialog] = useState(null);

    const scanDialogTimer = useRef(null);

    const showScanDialog = (dialog) => {
        if (scanDialogTimer.current) {
            clearTimeout(scanDialogTimer.current);
        }

        setScanDialog(dialog);

        scanDialogTimer.current = setTimeout(() => {
            setScanDialog(null);
            scanDialogTimer.current = null;
        }, 3000);
    };

    // =========================================
    // Format Semester Date
    // =========================================

    const formatSemesterDate = (value) => {
        if (!value) return "-";

        const [year, month, day] = value
            .split("-")
            .map(Number);

        if (!year || !month || !day) return "-";

        return new Date(
            year,
            month - 1,
            day
        ).toLocaleDateString("th-TH", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        });
    };

    // =========================================
    // Fetch Data
    // =========================================

    useEffect(() => {
        let isMounted = true;

        const refreshScans = async () => {
            try {
                const [
                    scanResponse,
                    subjectResponse,
                    semesterResponse
                ] = await Promise.all([
                    fetch(
                        `${API_BASE_URL}/api/scans/recent`,
                        { cache: "no-store" }
                    ),

                    fetch(
                        `${API_BASE_URL}/api/current-subject`,
                        { cache: "no-store" }
                    ),

                    fetch(
                        `${API_BASE_URL}/api/checkin/semester`,
                        { cache: "no-store" }
                    )
                ]);

                if (!scanResponse.ok) {
                    throw new Error(
                        `Scan API HTTP ${scanResponse.status}`
                    );
                }

                if (!subjectResponse.ok) {
                    throw new Error(
                        `Subject API HTTP ${subjectResponse.status}`
                    );
                }

                if (!semesterResponse.ok) {
                    throw new Error(
                        `Semester API HTTP ${semesterResponse.status}`
                    );
                }

                const [
                    logs,
                    subject,
                    semesterData
                ] = await Promise.all([
                    scanResponse.json(),
                    subjectResponse.json(),
                    semesterResponse.json()
                ]);

                if (!isMounted) return;

                // กรองรายการสแกนของวันนี้
                const today = getTodayThaiDateString();

                const todayLogs = (Array.isArray(logs) ? logs : [])
                    .filter(
                        (log) =>
                            getThaiDateString(log.scanned_at) === today
                    );

                setScans(todayLogs);

                setCurrentSubject(subject);

                setCurrentSemester(
                    semesterData.active
                        ? semesterData.semester
                        : null
                );

                setError("");

            } catch (err) {
                console.error(
                    "ไม่สามารถดึงข้อมูลล่าสุดได้:",
                    err
                );

                if (isMounted) {
                    setError(
                        "ไม่สามารถโหลดข้อมูลล่าสุดได้"
                    );
                }

            } finally {
                if (isMounted) {
                    setLoading(false);
                }
            }
        };

        refreshScans();

        const intervalId = setInterval(
            refreshScans,
            5000
        );

        return () => {
            isMounted = false;
            clearInterval(intervalId);
        };

    }, []);

    // =========================================
    // Automatic Fingerprint Check-in
    // Scan continuously only while a subject is active.
    // =========================================

    useEffect(() => {
        if (!currentSubject?.active) {
            setScanning(false);
            setScanMessage("ขณะนี้ไม่มีรายวิชาที่กำลังเรียน จึงปิดการสแกนลายนิ้วมือ");
            setScanDialog(null);
            return;
        }

        let cancelled = false;
        let waitingTimer = null;

        const wait = (ms) => new Promise((resolve) => {
            waitingTimer = setTimeout(resolve, ms);
        });

        const refreshTodayScans = async () => {
            try {
                const response = await fetch(
                    `${API_BASE_URL}/api/scans/recent`,
                    { cache: "no-store" }
                );
                if (!response.ok) return;

                const logs = await response.json();
                const today = getTodayThaiDateString();

                if (!cancelled) {
                    setScans((Array.isArray(logs) ? logs : []).filter(
                        (log) => getThaiDateString(log.scanned_at) === today
                    ));
                }
            } catch (err) {
                console.error("Unable to refresh scan logs:", err);
            }
        };

        const scanContinuously = async () => {
            setScanning(true);
            setScanMessage("กำลังรอวางนิ้วบนเครื่องสแกน ZK9500...");

            while (!cancelled) {
                try {
                    let data;
                    let responseStatus = 200;
                    try {
                        data = await scannerRequest("/api/scanner/checkin", {
                            method: "POST",
                        });
                    } catch (error) {
                        responseStatus = error.status || 0;
                        data = error.data || { message: error.message };
                    }

                    if (cancelled) break;

                    // HTTP 408 means no fingerprint was placed before timeout.
                    // Keep waiting for the next scan without showing an error popup.
                    if (responseStatus === 408) {
                        setScanMessage("กำลังรอวางนิ้วบนเครื่องสแกน...");
                        continue;
                    }

                    if (responseStatus === 200 && data.success) {
                        const user = data.user || {};
                        const attendance = data.attendance || {};

                        showScanDialog({
                            success: true,
                            title: data.already_checked_in ? "เช็คชื่อแล้ว" : "เช็คชื่อสำเร็จ",
                            message: data.message || "บันทึกเวลาเข้าเรียนเรียบร้อยแล้ว",
                            studentId: user.student_id,
                            fullName: user.full_name,
                            department: user.department,
                            status: attendance.status,
                            scannedAt: attendance.scanned_at,
                            subjectName: attendance.subject_name || currentSubject?.name,
                        });

                        setScanMessage("สแกนสำเร็จแล้ว พร้อมรับการสแกนคนถัดไป");
                        await refreshTodayScans();

                        // Brief pause before asking the scanner for the next finger.
                        await wait(1200);
                        continue;
                    }

                    // Unknown fingerprints should not stop the continuous scan loop.
                    if (responseStatus === 404) {
                        showScanDialog({
                            success: false,
                            title: "ไม่พบข้อมูลลายนิ้วมือ",
                            message: data.message || "ลายนิ้วมือไม่ตรงกับข้อมูลในระบบ กรุณาลองอีกครั้ง"
                        });

                        setScanMessage("กำลังรอวางนิ้วบนเครื่องสแกน...");
                        await wait(1200);
                        continue;
                    }

                    // Section mismatch: show the message and continue scanning.
                    if (responseStatus === 403 && data.section_mismatch) {
                        showScanDialog({
                            success: false,
                            title: "กลุ่มเรียนไม่ตรงกัน",
                            message: data.message || "นักศึกษาไม่ได้อยู่ในกลุ่มเรียนของรายวิชานี้"
                        });

                        await wait(2000);
                        continue;
                    }

                    setScanMessage(
                        data.message || `เครื่องสแกนตอบกลับ HTTP ${responseStatus}`
                    );
                    await wait(3000);
                } catch (err) {
                    if (cancelled) break;

                    console.error("Fingerprint check-in error:", err);
                    setScanMessage(
                        "ไม่สามารถเชื่อมต่อ Scanner Agent ได้ กรุณาเปิด ScannerAgent.exe และ Pair เครื่องก่อนใช้งาน"
                    );
                    await wait(3000);
                }
            }

            if (!cancelled) {
                setScanning(false);
            }
        };

        scanContinuously();

        return () => {
            cancelled = true;

            if (waitingTimer) {
                clearTimeout(waitingTimer);
            }

            if (scanDialogTimer.current) {
                clearTimeout(scanDialogTimer.current);
                scanDialogTimer.current = null;
            }

            setScanning(false);
        };
    }, [
        currentSubject?.active,
        currentSubject?.code,
        currentSubject?.start_time,
        currentSubject?.end_time,
    ]);

    const formatAttendanceTime = (value) => {
        if (!value) return "-";
        return formatScanDate(value);
    };

    // =========================================
    // Get Scan Status
    // =========================================

    const getStatus = (status, fingerprintId) => {
        const statusMap = {
            late: {
                label: "มาสาย",
                className: "warn"
            },

            on_time: {
                label: "ตรงเวลา",
                className: "ok"
            },

            matched: {
                label: "พบข้อมูล",
                className: "ok"
            },

            no_class: {
                label: "ไม่มีวิชาในเวลานี้",
                className: "warn"
            },

            unmatched: {
                label: `ไม่พบผู้ใช้ (${fingerprintId ?? ""})`,
                className: "warn"
            }
        };

        const result = statusMap[status];

        return (
            <span className={`tag ${result?.className ?? ""}`}>
                {result?.label ?? status ?? "-"}
            </span>
        );
    };

    // =========================================
    // Render
    // =========================================

    return (
        <>
            <div className="page-header">
                <h1>รายการสแกนล่าสุด</h1>

                <span className="badge live">
                    ● อัปเดตอัตโนมัติทุก 5 วินาที
                </span>
            </div>

            {/* Automatic Fingerprint Scanner */}
            <div className="card" style={{ marginBottom: "1rem", padding: "1rem" }}>
                <h2 style={{ marginTop: 0 }}>เช็คชื่อด้วยลายนิ้วมือ</h2>

                {currentSubject?.active ? (
                    <>
                        <p className="hint">
                            ระบบเปิดเครื่องสแกนอัตโนมัติสำหรับวิชาที่กำลังเรียน
                            ไม่ต้องกดปุ่มเริ่มสแกน
                        </p>
                        <p
                            role="status"
                            style={{
                                color: scanning ? "#16a34a" : "#64748b",
                                fontWeight: 600,
                            }}
                        >
                            {scanning
                                ? "● เครื่องสแกนพร้อมใช้งาน"
                                : "กำลังเตรียมเครื่องสแกน..."}
                        </p>
                        <p className="hint">{scanMessage}</p>

                        {scanDialog && (
                            <div
                                style={{
                                    position: "fixed",
                                    inset: 0,
                                    zIndex: 9999,
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    background: "rgba(0, 0, 0, 0.45)",
                                    padding: "1rem"
                                }}
                                aria-live="assertive"
                                role="alert"
                            >
                                <div
                                    style={{
                                        width: "100%",
                                        maxWidth: "420px",
                                        padding: "2rem",
                                        borderRadius: "16px",
                                        background: "#fff",
                                        textAlign: "center",
                                        boxShadow: "0 10px 40px rgba(0,0,0,0.2)",
                                        borderTop: `6px solid ${scanDialog.success ? "#16a34a" : "#dc2626"}`
                                    }}
                                >
                                    <div
                                        style={{
                                            fontSize: "48px",
                                            marginBottom: "0.75rem"
                                        }}
                                    >
                                        {scanDialog.success ? "✓" : "✕"}
                                    </div>

                                    <h2
                                        style={{
                                            margin: "0 0 0.75rem",
                                            color: scanDialog.success ? "#15803d" : "#dc2626"
                                        }}
                                    >
                                        {scanDialog.title}
                                    </h2>

                                    <p style={{ marginBottom: "1rem" }}>
                                        {scanDialog.message}
                                    </p>

                                    {scanDialog.success && (
                                        <>
                                            <p><strong>รหัส:</strong> {scanDialog.studentId ?? "-"}</p>
                                            <p><strong>ชื่อ:</strong> {scanDialog.fullName ?? "-"}</p>
                                            <p><strong>หน่วยงาน/สาขา:</strong> {scanDialog.department ?? "-"}</p>
                                            <p><strong>วิชา:</strong> {scanDialog.subjectName ?? currentSubject?.name ?? "-"}</p>
                                            <p>
                                                <strong>สถานะ:</strong>{" "}
                                                {scanDialog.status === "on_time"
                                                    ? "ตรงเวลา"
                                                    : scanDialog.status === "late"
                                                        ? "มาสาย"
                                                        : scanDialog.status === "no_class"
                                                            ? "ไม่มีวิชาในเวลานี้"
                                                            : scanDialog.status ?? "-"}
                                            </p>
                                            <p>
                                                <strong>เวลาสแกน:</strong>{" "}
                                                {formatAttendanceTime(scanDialog.scannedAt)}
                                            </p>
                                        </>
                                    )}

                                    <p
                                        style={{
                                            color: "#64748b",
                                            fontSize: "0.85rem",
                                            marginTop: "1.5rem",
                                            marginBottom: 0
                                        }}
                                    >
                                        Popup จะปิดอัตโนมัติใน 3 วินาที
                                    </p>
                                </div>
                            </div>
                        )}
                    </>
                ) : (
                    <div
                        style={{
                            padding: "1rem",
                            borderRadius: "10px",
                            background: "#fff7ed",
                            border: "1px solid #fed7aa",
                        }}
                    >
                        <strong style={{ color: "#c2410c" }}>No Active Subject</strong>
                        <p className="hint" style={{ marginBottom: 0 }}>
                            ขณะนี้ไม่มีรายวิชาที่กำลังเรียน ระบบปิดการสแกนลายนิ้วมือ
                        </p>
                    </div>
                )}
            </div>

            {/* Current Semester */}
            {/* <div
                className="card"
                style={{
                    marginBottom: "1rem",
                    padding: "1rem"
                }}
            >
                <h2 style={{ marginTop: 0 }}>
                    ภาคเรียนปัจจุบัน
                </h2>

                {currentSemester ? (
                    <div>
                        <h2 style={{ color: "#16a34a" }}>
                            {currentSemester.semester_name}
                        </h2>

                        <p>
                            <strong>วันเริ่มต้น:</strong>{" "}
                            {formatSemesterDate(
                                currentSemester.start_date
                            )}
                        </p>

                        <p>
                            <strong>วันสิ้นสุด:</strong>{" "}
                            {formatSemesterDate(
                                currentSemester.end_date
                            )}
                        </p>

                        <span className="tag ok">
                            กำลังใช้งาน
                        </span>
                    </div>
                ) : (
                    <p className="hint">
                        ยังไม่มีภาคเรียนที่เปิดใช้งาน
                    </p>
                )}
            </div> */}

            {/* Current Subject */}
            <div
                className="card"
                style={{
                    marginBottom: "1rem",
                    padding: "1rem"
                }}
            >
                <h2 style={{ marginTop: 0 }}>
                    รายวิชาปัจจุบัน
                </h2>

                <div id="current-subject">
                    {currentSubject?.active ? (
                        <div>
                            <p>
                                <strong>รหัสวิชา:</strong>{" "}
                                {currentSubject.code ?? "-"}
                            </p>

                            <p>
                                <strong>ชื่อวิชา:</strong>{" "}
                                {currentSubject.name ?? "-"}
                            </p>

                            <p>
                                <strong>กลุ่มเรียน:</strong>{" "}
                                {currentSubject.section_id ?? "-"}
                            </p>

                            <p>
                                <strong>เวลาเรียน:</strong>{" "}
                                {currentSubject.start_time ?? "-"}
                                {" - "}
                                {currentSubject.end_time ?? "-"}
                            </p>
                        </div>
                    ) : (
                        <p className="hint">
                            ขณะนี้ไม่มีรายวิชาที่กำลังเรียน
                        </p>
                    )}
                </div>
            </div>

            {/* Recent Scan Logs: show only when a subject is active */}
            {currentSubject?.active && (
                <div className="card">
                    <div className="table-container">
                        <table
                            className="data-table"
                            id="scan-table"
                        >
                            <thead>
                                <tr>
                                    <th>เวลาที่สแกน</th>
                                    <th>รหัสนักศึกษา/บุคลากร</th>
                                    <th>ชื่อ-นามสกุล</th>
                                    <th>หน่วยงาน/สาขา</th>
                                    <th>รายวิชา</th>
                                    <th>สถานะ</th>
                                    <th>จำนวนมาเรียน</th>
                                    <th>จำนวนขาดเรียน</th>
                                </tr>
                            </thead>

                            <tbody>
                                {loading ? (
                                    <tr>
                                        <td
                                            colSpan="8"
                                            className="empty"
                                        >
                                            กำลังโหลดข้อมูล...
                                        </td>
                                    </tr>
                                ) : scans.length === 0 ? (
                                    <tr>
                                        <td
                                            colSpan="8"
                                            className="empty"
                                        >
                                            วันนี้ยังไม่มีรายการสแกน
                                        </td>
                                    </tr>
                                ) : (
                                    scans.map((log, index) => (
                                        <tr
                                            key={
                                                log.id ??
                                                `${log.scanned_at}-${index}`
                                            }
                                        >
                                            <td data-label="เวลาที่สแกน">
                                                {formatScanDate(
                                                    log.scanned_at
                                                )}
                                            </td>

                                            <td data-label="รหัสนักศึกษา/บุคลากร">
                                                {log.student_id ?? "-"}
                                            </td>

                                            <td data-label="ชื่อ-นามสกุล">
                                                {log.full_name ?? "-"}
                                            </td>

                                            <td data-label="หน่วยงาน/สาขา">
                                                {log.department ?? "-"}
                                            </td>

                                            <td data-label="รายวิชา">
                                                {log.subject_code ??
                                                    log.subject_name ??
                                                    "-"}
                                            </td>

                                            <td data-label="สถานะ">
                                                {getStatus(
                                                    log.status,
                                                    log.fingerprint_id
                                                )}
                                            </td>

                                            <td data-label="จำนวนมาเรียน">
                                                {log.attended_count ?? 0}
                                            </td>

                                            <td data-label="จำนวนขาดเรียน">
                                                {log.absent_count ?? 0}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {error && (
                        <p
                            className="hint"
                            role="alert"
                        >
                            {error}
                        </p>
                    )}
                </div>
            )}

        </>
    );
}

export default CheckIn;
