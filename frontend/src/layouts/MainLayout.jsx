import { useCallback, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuthProvider";
import {
  getScannerHealth,
} from "../services/scanner-agent.service";

function MainLayout() {
  const { admin, teacher, role, logout, openLogin } = useAdminAuth();
  const [scannerState, setScannerState] = useState("checking");
  const [scannerMessage, setScannerMessage] = useState("กำลังตรวจสอบ Scanner Agent...");
  const [deviceCount, setDeviceCount] = useState(0);
  const [busy, setBusy] = useState(false);

  const checkScanner = useCallback(async () => {
    try {
      const result = await getScannerHealth();

      setScannerState(result.connected ? "connected" : "disconnected");

      setScannerMessage(
        result.message ||
        (result.connected ? "Scanner is ready" : "ไม่พบเครื่องสแกน")
      );

      setDeviceCount(result.device_count || 0);

    } catch (error) {
      setScannerState("offline");
      setScannerMessage(
        error.message || "ไม่สามารถเชื่อมต่อ Scanner Agent ได้"
      );
      setDeviceCount(0);
    }
  }, []);

  useEffect(() => {
    checkScanner();
    const timer = window.setInterval(checkScanner, 10000);
    return () => window.clearInterval(timer);
  }, [checkScanner]);

  const handlePair = async (event) => {
    event.preventDefault();
    if (!pairingCode.trim()) {
      setScannerMessage("กรุณากรอก Pairing Code");
      return;
    }
    setBusy(true);
    try {
      await pairScanner(pairingCode.trim());
      setPairingCode("");
      await checkScanner();
    } catch (error) {
      setScannerState("unpaired");
      setScannerMessage(error.message || "Pair เครื่องไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  const handleUnpair = async () => {
    setBusy(true);
    try {
      await unpairScanner();
      setScannerState("unpaired");
      setScannerMessage("ยกเลิกการ Pair แล้ว");
      setDeviceCount(0);
    } catch (error) {
      setScannerMessage(error.message || "ยกเลิก Pair ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };

  const statusColor = scannerState === "connected" ? "#15803d"
    : scannerState === "checking" ? "#64748b" : "#b45309";
  const location = useLocation();
  const isCheckinPage = location.pathname === "/checkin";
  const isLoggedIn = Boolean(admin || teacher);
  const isAdmin = Boolean(admin);
  const isTeacher = Boolean(teacher);
  return (
    <>
      <header className="topbar">
        <div className="brand">ระบบสแกนลายนิ้วมือ</div>
        <nav>
          <NavLink to="/" end>หน้าแรก</NavLink>
          <NavLink to="/checkin">เช็คชื่อ</NavLink>
          <NavLink to="/student-verification">ตรวจสอบนักศึกษา</NavLink>

          {isLoggedIn && (
            <>
              <NavLink to="/users">ผู้ใช้งาน</NavLink>
              <NavLink to="/sections">กลุ่มเรียน</NavLink>
              <NavLink to="/subjects">วิชา</NavLink>
              <NavLink to="/reports">รายงาน</NavLink>
            </>
          )}

          {isAdmin && (
            <>
              <NavLink to="/semesters">จัดการภาคเรียน</NavLink>
              <NavLink to="/teachers">จัดการอาจารย์</NavLink>
            </>
          )}
        </nav>
      </header>

      <main className="container">
        {isCheckinPage && (
          <section
            className="card scanner-status"
            style={{ marginBottom: "1rem", padding: "1rem" }}
            aria-label="สถานะเครื่องสแกนลายนิ้วมือ"
          >
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.75rem",
                alignItems: "center",
                justifyContent: "space-between"
              }}
            >
              <div>
                <strong>Scanner Agent</strong>

                <div
                  style={{
                    color: statusColor,
                    fontWeight: 600,
                    marginTop: 4
                  }}
                  role="status"
                >
                  ● {scannerMessage}
                  {scannerState === "connected"
                    ? ` (พบอุปกรณ์ ${deviceCount} เครื่อง)`
                    : ""}
                </div>
              </div>

              <button
                type="button"
                onClick={checkScanner}
              >
                ตรวจสอบอีกครั้ง
              </button>
            </div>
          </section>
        )}

        <div className="admin-session-bar">
          {admin ? <><span>Admin: {admin.full_name || admin.username}</span><button type="button" className="btn-secondary" onClick={logout}>ออกจากระบบ</button></> : teacher ? <><span>อาจารย์: {teacher.full_name || teacher.username}</span><button type="button" className="btn-secondary" onClick={logout}>ออกจากระบบ</button></> : <button type="button" className="btn-secondary" onClick={openLogin}>เข้าสู่ระบบ</button>}
        </div>
        <Outlet />
      </main>
    </>
  );
}

export default MainLayout;
